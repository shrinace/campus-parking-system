const reservations = require('../models/reservationModel');
const S = require('../utils/serialize');
const sessions = require('../models/sessionModel');
const { parse, parseSpaceCode } = require('../utils/ids');
const { forbidden, notFound } = require('../utils/errors');

exports.list = async (req, res) => {
  const rows = await reservations.listRows({ userId: req.user.role === 'admin' ? null : req.user.id });
  res.json({ reservations: rows.map(S.reservationTx) });
};
exports.create = async (req, res) => {
  const b = req.body || {};
  const row = await reservations.create(req.user, parse('vehicle', b.vehicleId), parseSpaceCode(b.spaceId));
  res.status(201).json({ reservation: S.reservationTx(row) });
};
exports.cancel = async (req, res) => { await reservations.cancel(req.user, parse('reservation', req.params.id)); res.json({ ok: true }); };
exports.start = async (req, res) => {              // admin only (route-level): reservation → active parking session
  const sid = await reservations.start(parse('reservation', req.params.id));
  res.json({ session: S.sessionTx(await sessions.findRow(sid)) });
};
