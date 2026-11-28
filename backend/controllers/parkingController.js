const parking = require('../models/parkingModel');
const S = require('../utils/serialize');
const { parseSpaceCode } = require('../utils/ids');
const { badRequest } = require('../utils/errors');

const viewer = req => ({ isAdmin: req.user.role === 'admin', userId: req.user.id });

exports.zones = async (_req, res) => res.json({ zones: (await parking.listZones()).map(S.zone) });
exports.spaces = async (req, res) => res.json({ spaces: (await parking.listSpaces(viewer(req))).map(x => S.space(x.row, x.occ)) });
exports.availability = async (_req, res) => {
  const rows = await parking.availability();
  const zones = rows.map(r => ({ zone: r.zone, vehicleType: r.vehicle_type, hourlyRate: r.hourly_rate, available: Number(r.available), occupied: Number(r.occupied),
    reserved: Number(r.reserved), maintenance: Number(r.maintenance), total: Number(r.total) }));
  res.json({ zones, counts: await parking.counts() });
};

exports.add = async (req, res) => {
  const b = req.body || {};
  const zone = String(b.zone || '').trim().toUpperCase(), number = Number(b.number);
  if (!/^[A-Z]$/.test(zone)) throw badRequest('Zone must be a single letter A–Z');
  if (!Number.isInteger(number) || number < 1 || number > 999) throw badRequest('Enter a valid space number');
  if (!['Two-Wheeler', 'Four-Wheeler'].includes(b.vehicleType)) throw badRequest('Choose a zone type');
  res.status(201).json({ id: await parking.addSpace(zone, number, b.vehicleType) });
};
exports.remove = async (req, res) => { await parking.removeSpace(parseSpaceCode(req.params.id)); res.json({ ok: true }); };
exports.setStatus = async (req, res) => res.json({ space: await parking.setStatus(parseSpaceCode(req.params.id), (req.body || {}).status) });
