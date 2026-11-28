const sessions = require('../models/sessionModel');
const S = require('../utils/serialize');
const { parse, parseSpaceCode } = require('../utils/ids');
const { badRequest } = require('../utils/errors');

exports.list = async (req, res) => {
  const rows = await sessions.listRows({ userId: req.user.role === 'admin' ? null : req.user.id });
  res.json({ sessions: rows.map(S.sessionTx) });
};
exports.entry = async (req, res) => {              // admin/gate only
  const b = req.body || {};
  const row = await sessions.entry(parse('vehicle', b.vehicleId), b.spaceId ? parseSpaceCode(b.spaceId) : null);
  res.status(201).json({ session: S.sessionTx(row) });
};
exports.checkout = async (req, res) => {
  const method = (req.body || {}).paymentMethod || 'cash';
  if (!['cash', 'card', 'upi', 'wallet', 'later'].includes(method)) throw badRequest('Unsupported payment method');
  res.json({ session: S.sessionTx(await sessions.checkout(parse('session', req.params.id), method)) });
};
exports.estimate = async (req, res) => res.json(await sessions.estimate(parse('session', req.params.id), req.user));
