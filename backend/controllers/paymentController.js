const payments = require('../models/paymentModel');
const P = require('../utils/payment');
const { fmt, parse } = require('../utils/ids');
const { badRequest, notFound, forbidden, conflict } = require('../utils/errors');

const NOTICE = 'DEMO PAYMENT – NO REAL MONEY TRANSFERRED';
const ms = d => (d ? new Date(d).getTime() : null);

/** One ledger row in the shape the dashboards use. */
const view = r => ({
  transactionId: r.txn, status: r.status, source: r.pay_source, method: r.method, methodLabel: P.methodLabel(r.method, r.pay_source),
  amount: Number(r.amount), time: ms(r.tx_time), failureReason: r.failure_reason || null,
  receiptNo: r.status === 'successful' ? 'RCPT-' + String(r.payment_id).padStart(6, '0') : null,
  sessionId: fmt('session', r.session_id), spaceId: r.zone_code + r.space_number, plate: r.plate, vehicleType: r.vehicle_type,
  entry: ms(r.entry_time), exit: ms(r.exit_time), minutes: r.duration_minutes,
  user: { id: fmt('user', r.user_id), name: r.user_name, email: r.user_email },
});

/** Signed-in user: what is due now + own history. */
exports.mine = async (req, res) => {
  const uid = req.user.id;
  const [dues, rows, totals] = await Promise.all([payments.dues(uid), payments.list({ userId: uid }), payments.totals({ userId: uid })]);
  res.json({
    notice: NOTICE,
    dues: dues.map(d => ({
      sessionId: fmt('session', d.session_id), plate: d.plate, vehicleType: d.vehicle_type, spaceId: d.zone_code + d.space_number,
      parked: d.session_status === 'active', entry: ms(d.entry_time), exit: ms(d.exit_time), minutes: d.minutes,
      hourlyRate: d.hourly_rate, amount: d.amount,
      status: d.last && d.last.status === 'failed' ? 'failed' : 'pending',
      failureReason: d.last && d.last.status === 'failed' ? d.last.failure_reason : null,
    })),
    history: rows.map(view),
    totals,
  });
};

exports.initiate = async (req, res) => {
  const b = req.body || {};
  // Any amount sent here is ignored on purpose: the server calculates it from the parking session.
  const txnId = await payments.initiate(req.user, parse('session', b.sessionId), P.method(b.method));
  const row = await payments.findByTransactionId(txnId);
  res.status(201).json({ notice: NOTICE, payment: view(row), endsSession: !row.exit_time });
};

exports.confirm = async (req, res) => {
  const b = req.body || {};
  if (b.simulateFailure !== undefined && typeof b.simulateFailure !== 'boolean') throw badRequest('simulateFailure must be true or false');
  const row = await payments.confirm(req.user, P.transactionId(req.params.txnId), { amount: b.amount, simulateFailure: b.simulateFailure });
  res.json({ notice: NOTICE, payment: view(row) });
};

exports.receipt = async (req, res) => {
  const row = await payments.findByTransactionId(P.transactionId(req.params.txnId));
  if (!row) throw notFound('Unknown transaction');
  if (req.user.role !== 'admin' && row.user_id !== req.user.id) throw forbidden('You can only access your own payments');
  if (row.status !== 'successful') throw conflict('A receipt is available only for a successful payment');
  res.json({ notice: NOTICE, receipt: view(row) });
};

/** Admin: every transaction, with filters ?from=YYYY-MM-DD&to=YYYY-MM-DD&userId=U2&status=successful */
exports.all = async (req, res) => {
  const q = req.query, filters = {};
  if (q.from) filters.from = P.localDate(q.from);
  if (q.to) filters.to = P.localDate(q.to, 1);               // "to" date is included
  if (filters.from && filters.to && filters.from >= filters.to) throw badRequest('"From" date must not be after "To" date');
  if (q.userId) filters.userId = parse('user', q.userId);
  if (q.status) {
    if (!P.STATUSES.includes(q.status)) throw badRequest('Status must be pending, successful or failed');
    filters.status = q.status;
  }
  const [rows, totals, overall] = await Promise.all([payments.list(filters), payments.totals(filters), payments.totals()]);
  res.json({ notice: NOTICE, transactions: rows.map(view), totals, overall });
};

exports.collect = async (req, res) => {
  const row = await payments.collectCash(parse('session', (req.body || {}).sessionId));
  res.status(201).json({ payment: view(row) });
};
