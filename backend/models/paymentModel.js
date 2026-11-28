// DEMO payment system — nothing here talks to a bank or payment gateway.
//
// Rules enforced here (server side):
//   * the amount is ALWAYS calculated from the parking session; a client amount is only compared, never used;
//   * one successful payment per parking session (row lock + UNIQUE keys on `payments` and `payment_transactions`);
//   * every writer locks the parking-session row first, so user payment, counter checkout and
//     cash collection cannot overlap.
const { query, one, withTx } = require('../config/db');
const { HttpError, badRequest, conflict, notFound, forbidden } = require('../utils/errors');
const { calcFee } = require('../utils/fee');
const P = require('../utils/payment');
const sessionModel = require('./sessionModel');

const ownPayment = () => forbidden('You can only access your own payments');

/** Payable facts about a session. Call after sessionModel.lockSession so the values cannot change underneath us. */
async function loadPayable(c, sessionId, userId) {
  const s = await sessionModel.sessionWithRate(sessionId, c);
  if (!s) throw notFound('Unknown parking session');
  if (s.owner_id !== userId) throw ownPayment();
  return s;
}
const paymentFor = (c, sessionId) => one('SELECT id, status FROM payments WHERE session_id = ?', [sessionId], c);
/** Amount due right now: running fee while parked, the stored final fee after exit. */
const amountDue = (s, now) => (s.status === 'active' ? calcFee(s.entry_time, now, s.hourly_rate).fee : Number(s.fee));

const failTxn = (c, id, reason, at = new Date()) =>
  query("UPDATE payment_transactions SET status = 'failed', failure_reason = ?, completed_at = ? WHERE id = ? AND status = 'pending'", [reason, at, id], c);

/** Step 1 "Pay Now": create (or reuse) the pending transaction shown on the confirmation screen. */
function initiate(actor, sessionId, method) {
  return withTx(async c => {
    if (!(await sessionModel.lockSession(c, sessionId))) throw notFound('Unknown parking session');
    const s = await loadPayable(c, sessionId, actor.id);
    if (await paymentFor(c, sessionId)) throw conflict('This parking session has already been paid');
    const now = new Date();
    const amount = amountDue(s, now);
    if (!(amount > 0)) throw conflict('Nothing is due for this parking session');
    const open = await one("SELECT id, transaction_id FROM payment_transactions WHERE session_id = ? AND status = 'pending'", [sessionId], c);
    if (open) {                       // re-opening the payment screen keeps the same transaction ID
      await query('UPDATE payment_transactions SET method = ?, amount = ?, created_at = ? WHERE id = ?', [method, amount, now, open.id], c);
      return open.transaction_id;
    }
    const txnId = P.newTransactionId(now);
    await query('INSERT INTO payment_transactions (transaction_id, session_id, user_id, method, amount, status, created_at) VALUES (?,?,?,?,?, \'pending\', ?)',
      [txnId, sessionId, actor.id, method, amount, now], c);
    return txnId;
  });
}

/** Step 2 "Confirm Demo Payment". Failures are COMMITTED (so they appear in history) and then reported to the caller. */
async function confirm(actor, txnId, { amount, simulateFailure = false } = {}) {
  const ref = await one('SELECT id, session_id, user_id FROM payment_transactions WHERE transaction_id = ?', [txnId]);
  if (!ref) throw notFound('Unknown transaction');
  if (ref.user_id !== actor.id) throw ownPayment();

  const outcome = await withTx(async c => {
    await sessionModel.lockSession(c, ref.session_id);
    const t = await one('SELECT id, session_id, method, amount, status FROM payment_transactions WHERE id = ? FOR UPDATE', [ref.id], c);
    if (t.status !== 'pending') return { error: conflict(t.status === 'successful' ? 'This payment has already been completed' : 'This transaction has failed — start a new payment') };
    const s = await loadPayable(c, t.session_id, actor.id);
    if (await paymentFor(c, t.session_id)) {
      await failTxn(c, t.id, 'Session was already paid');
      return { error: conflict('This parking session has already been paid') };
    }
    const now = new Date();
    if (amount !== undefined && !P.sameAmount(amount, t.amount)) {
      await failTxn(c, t.id, 'Rejected: submitted amount did not match the parking fee', now);
      return { error: badRequest('Invalid payment amount — the transaction was rejected') };
    }
    const due = amountDue(s, now);
    if (!P.sameAmount(due, t.amount)) {            // another billing hour started since the screen was opened
      await query('UPDATE payment_transactions SET amount = ? WHERE id = ?', [due, t.id], c);
      const e = new HttpError(409, `The parking fee is now ₹${due}. Please review and confirm again.`);
      e.code = 'FEE_CHANGED';
      return { error: e };
    }
    if (simulateFailure) {
      await failTxn(c, t.id, 'Simulated failure (chosen on the demo screen)', now);
      return {};
    }
    if (s.status === 'active') await sessionModel.closeSession(c, s, now);      // pay & exit: record exit, release the bay
    const [r] = await c.query("INSERT INTO payments (session_id, amount, method, status, paid_at) VALUES (?,?,?, 'paid', ?)",
      [t.session_id, due, P.ledgerMethod(t.method), now]);
    await query("UPDATE payment_transactions SET status = 'successful', payment_id = ?, completed_at = ? WHERE id = ?", [r.insertId, now, t.id], c);
    return {};
  });
  if (outcome.error) throw outcome.error;
  return findByTransactionId(txnId);
}

/** Admin: take cash at the counter for a vehicle that left without paying. */
function collectCash(sessionId) {
  return withTx(async c => {
    if (!(await sessionModel.lockSession(c, sessionId))) throw notFound('Unknown parking session');
    const s = await sessionModel.sessionWithRate(sessionId, c);
    if (s.status !== 'completed') throw conflict('Check the vehicle out first (Vehicle Exit)');
    if (await paymentFor(c, sessionId)) throw conflict('This parking session has already been paid');
    if (!(Number(s.fee) > 0)) throw conflict('Nothing is due for this parking session');
    const now = new Date();
    const [r] = await c.query("INSERT INTO payments (session_id, amount, method, status, paid_at) VALUES (?,?, 'cash', 'paid', ?)", [sessionId, s.fee, now]);
    await sessionModel.settlePending(c, sessionId, now);
    return P.counterId(r.insertId);
  }).then(findByTransactionId);
}

/* ---------------- READING ---------------- */
const DETAIL = `s.id AS session_id, s.entry_time, s.exit_time, s.duration_minutes, z.code AS zone_code, sp.number AS space_number,
                v.plate, v.vehicle_type, u.id AS user_id, u.name AS user_name, u.email AS user_email`;
const JOINS = `JOIN vehicles v ON v.id = s.vehicle_id JOIN users u ON u.id = v.owner_id
               JOIN parking_spaces sp ON sp.id = s.space_id JOIN parking_zones z ON z.id = sp.zone_id`;

/** One list made of: online demo attempts + counter payments + exited-but-unpaid sessions. */
const LEDGER = `
  SELECT t.transaction_id AS txn, CONCAT(t.method) AS method, t.amount AS amount, CONCAT(t.status) AS status, 'online' AS pay_source,
         COALESCE(t.completed_at, t.created_at) AS tx_time, t.failure_reason AS failure_reason, t.payment_id AS payment_id, ${DETAIL}
    FROM payment_transactions t JOIN parking_sessions s ON s.id = t.session_id ${JOINS}
  UNION ALL
  SELECT CONCAT('CTR-', LPAD(p.id, 6, '0')), CONCAT(p.method), p.amount, CASE WHEN p.status = 'paid' THEN 'successful' ELSE 'refunded' END, 'counter',
         p.paid_at, NULL, p.id, ${DETAIL}
    FROM payments p JOIN parking_sessions s ON s.id = p.session_id ${JOINS}
   WHERE NOT EXISTS (SELECT 1 FROM payment_transactions x WHERE x.payment_id = p.id)
  UNION ALL
  SELECT NULL, NULL, s.fee, 'pending', 'due', s.exit_time, NULL, NULL, ${DETAIL}
    FROM parking_sessions s ${JOINS}
   WHERE s.status = 'completed' AND s.fee > 0
     AND NOT EXISTS (SELECT 1 FROM payments p2 WHERE p2.session_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM payment_transactions x2 WHERE x2.session_id = s.id AND x2.status = 'pending')`;

function where({ userId = null, status = null, from = null, to = null }) {
  const c = [], p = [];
  if (userId) { c.push('l.user_id = ?'); p.push(userId); }
  if (status) { c.push('l.status = ?'); p.push(status); }
  if (from) { c.push('l.tx_time >= ?'); p.push(from); }
  if (to) { c.push('l.tx_time < ?'); p.push(to); }
  return { sql: c.length ? ' WHERE ' + c.join(' AND ') : '', params: p };
}

function list(filters = {}, limit = 500) {
  const w = where(filters);
  return query(`SELECT * FROM (${LEDGER}) l${w.sql} ORDER BY l.tx_time DESC, l.session_id DESC LIMIT ?`, [...w.params, limit]);
}

/** Counts and sums for the same filters (calculated in SQL, so the row limit never affects them). */
async function totals(filters = {}) {
  const w = where(filters);
  const rows = await query(`SELECT l.status AS status, l.pay_source AS pay_source, COUNT(*) AS n, COALESCE(SUM(l.amount),0) AS total
                            FROM (${LEDGER}) l${w.sql} GROUP BY l.status, l.pay_source`, w.params);
  const out = { successfulCount: 0, revenue: 0, onlineRevenue: 0, counterRevenue: 0, pendingCount: 0, failedCount: 0 };
  for (const r of rows) {
    const n = Number(r.n), total = Number(r.total);
    if (r.status === 'successful') {
      out.successfulCount += n; out.revenue += total;
      if (r.pay_source === 'online') out.onlineRevenue += total; else out.counterRevenue += total;
    } else if (r.status === 'pending') out.pendingCount += n;
    else if (r.status === 'failed') out.failedCount += n;
  }
  return out;
}

const findByTransactionId = txnId => one(`SELECT * FROM (${LEDGER}) l WHERE l.txn = ?`, [txnId]);

/** Sessions of this user that still need paying: parked now, or exited without payment. */
async function dues(userId) {
  const rows = await query(`SELECT s.status AS session_status, s.fee, z.hourly_rate, ${DETAIL}
      FROM parking_sessions s ${JOINS}
     WHERE v.owner_id = ? AND (s.status = 'active' OR s.fee > 0)
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.session_id = s.id)
     ORDER BY s.entry_time`, [userId]);
  if (!rows.length) return [];
  const attempts = await query('SELECT session_id, transaction_id, status, failure_reason FROM payment_transactions WHERE user_id = ? ORDER BY id', [userId]);
  const latest = new Map(attempts.map(a => [a.session_id, a]));
  const now = new Date();
  return rows.map(r => {
    const live = r.session_status === 'active';
    const calc = live ? calcFee(r.entry_time, now, r.hourly_rate) : null;
    return { ...r, amount: live ? calc.fee : Number(r.fee), minutes: live ? calc.minutes : r.duration_minutes, last: latest.get(r.session_id) || null };
  });
}
module.exports = { initiate, confirm, collectCash, list, totals, dues, findByTransactionId };
