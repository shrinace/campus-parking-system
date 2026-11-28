const { query, one, withTx } = require('../config/db');
const { conflict, notFound } = require('../utils/errors');
const { calcFee } = require('../utils/fee');
const { openFor, spaceByCode, codeOf } = require('./shared');
const { guardOwner } = require('./vehicleModel');
const reservationModel = require('./reservationModel');
const S = require('../utils/serialize');

const BASE = `SELECT s.id, s.vehicle_id, s.reservation_id, s.entry_time, s.exit_time, s.fee, s.status, z.code AS zone_code, sp.number AS space_number, p.method AS pay_method
              FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id
              JOIN parking_spaces sp ON sp.id = s.space_id JOIN parking_zones z ON z.id = sp.zone_id
              LEFT JOIN payments p ON p.session_id = s.id`;

function listRows({ userId = null, onlyOpen = false, closedLimit = 300 } = {}) {
  const u = userId ? ' AND v.owner_id = ?' : '', p = userId ? [userId] : [];
  return Promise.all([
    query(`${BASE} WHERE s.status = 'active'${u} ORDER BY s.entry_time`, p),
    onlyOpen ? [] : query(`${BASE} WHERE s.status = 'completed'${u} ORDER BY s.exit_time DESC LIMIT ?`, [...p, closedLimit]),
  ]).then(([a, b]) => [...a, ...b]);
}
const findRow = id => one(`${BASE} WHERE s.id = ?`, [id]);

/** Everything the UI calls a "transaction" (sessions + reservations), oldest → newest. */
async function transactions({ userId = null, closedLimit = 300 } = {}) {
  const [ses, res] = await Promise.all([listRows({ userId, closedLimit }), reservationModel.listRows({ userId, closedLimit })]);
  return [...ses.map(S.sessionTx), ...res.map(S.reservationTx)].sort((a, b) => a.entry - b.entry);
}

/** Vehicle entry. spaceRef given → park in that bay; otherwise auto-allocate the nearest free bay for the vehicle's type. */
function entry(vehicleId, spaceRef = null) {
  return withTx(async c => {
    const v = await one('SELECT id, owner_id, vehicle_type, is_active FROM vehicles WHERE id = ? FOR UPDATE', [vehicleId], c);
    if (!v || !v.is_active) throw notFound('Unknown vehicle');
    const open = await openFor(c, v.id);
    if (open.session) throw conflict('Vehicle already parked');
    if (open.reservation) {
      const r = await reservationModel.findRow(open.reservation.id);
      throw conflict(`Vehicle has a reservation for space ${r.zone_code}${r.space_number} — use "Park Now" on that reservation`);
    }
    let sp;
    if (spaceRef) {
      sp = await spaceByCode(c, spaceRef, true);
      if (!sp || !sp.is_active) throw notFound('Unknown space');
      if (sp.vehicle_type !== v.vehicle_type) throw conflict(`Space ${codeOf(sp)} is a ${sp.vehicle_type} bay — ${v.vehicle_type} vehicles cannot use it`);
      if (sp.status !== 'available') throw conflict(`Space ${codeOf(sp)} is not available`);
    } else {
      sp = await one(`SELECT s.id, s.number, s.status, z.code AS zone_code FROM parking_spaces s JOIN parking_zones z ON z.id = s.zone_id
                      WHERE z.vehicle_type = ? AND s.status = 'available' AND s.is_active = 1
                      ORDER BY z.code, s.number LIMIT 1 FOR UPDATE OF s`, [v.vehicle_type], c);
      if (!sp) throw conflict(`No ${v.vehicle_type} space available`);
    }
    const [r] = await c.query("INSERT INTO parking_sessions (vehicle_id, space_id, entry_time, status) VALUES (?,?,?, 'active')", [v.id, sp.id, new Date()]);
    await query("UPDATE parking_spaces SET status = 'occupied' WHERE id = ?", [sp.id], c);
    return r.insertId;
  }).then(findRow);
}

async function sessionWithRate(id, conn, lock) {
  return one(`SELECT s.id, s.vehicle_id, s.space_id, s.entry_time, s.status, s.fee, z.hourly_rate, v.owner_id
              FROM parking_sessions s JOIN parking_spaces sp ON sp.id = s.space_id JOIN parking_zones z ON z.id = sp.zone_id
              JOIN vehicles v ON v.id = s.vehicle_id WHERE s.id = ?${lock ? ' FOR UPDATE OF s' : ''}`, [id], conn);
}

/** Lock one session row for the rest of the transaction. Used first by every payment writer. */
const lockSession = (conn, id) => one('SELECT id FROM parking_sessions WHERE id = ? FOR UPDATE', [id], conn);

/** Record exit time, duration and final fee, and release the bay. `s` comes from sessionWithRate (row already locked). */
async function closeSession(c, s, exit) {
  const { fee, minutes } = calcFee(s.entry_time, exit, s.hourly_rate);
  await query("UPDATE parking_sessions SET exit_time = ?, duration_minutes = ?, fee = ?, status = 'completed' WHERE id = ?", [exit, minutes, fee, s.id], c);
  await query("UPDATE parking_spaces SET status = 'available' WHERE id = ? AND status = 'occupied'", [s.space_id], c);
  return fee;
}

/** An online demo attempt left open becomes "failed" once the money is collected some other way. */
const settlePending = (c, sessionId, at) => query(
  "UPDATE payment_transactions SET status = 'failed', failure_reason = 'Settled at the counter', completed_at = ? WHERE session_id = ? AND status = 'pending'",
  [at, sessionId], c);

/** Close an active session. Normally the payment is recorded too (counter payment);
 *  method 'later' records the exit only, so the owner can pay from the User Dashboard. */
function checkout(id, method = 'cash') {
  return withTx(async c => {
    const s = await sessionWithRate(id, c, true);
    if (!s) throw notFound('Unknown ticket');
    if (s.status !== 'active') throw conflict('This ticket is not an active parking session');
    const exit = new Date();
    const fee = await closeSession(c, s, exit);
    if (method === 'later') return;
    await query('INSERT INTO payments (session_id, amount, method, status, paid_at) VALUES (?,?,?, \'paid\', ?)', [id, fee, method, exit], c);
    await settlePending(c, id, exit);
  }).then(() => findRow(id));
}

/** Fee so far for an active session (actor must own it unless admin). */
async function estimate(id, actor) {
  const s = await sessionWithRate(id, undefined, false);
  if (!s) throw notFound('Unknown ticket');
  if (actor.role !== 'admin') guardOwner({ owner_id: s.owner_id, is_active: 1 }, actor);
  if (s.status !== 'active') throw conflict('This ticket is not an active parking session');
  const now = new Date();
  return { ...calcFee(s.entry_time, now, s.hourly_rate), hourlyRate: s.hourly_rate, asOf: now.getTime() };
}
module.exports = { listRows, findRow, transactions, entry, checkout, estimate, sessionWithRate, lockSession, closeSession, settlePending };
