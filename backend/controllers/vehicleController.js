const vehicles = require('../models/vehicleModel');
const users = require('../models/userModel');
const S = require('../utils/serialize');
const V = require('../utils/validate');
const { parse } = require('../utils/ids');
const { notFound, forbidden, badRequest } = require('../utils/errors');

exports.list = async (req, res) => {
  const rows = req.user.role === 'admin' ? await vehicles.listAll() : await vehicles.listByOwner(req.user.id);
  res.json({ vehicles: rows.map(S.vehicle) });
};

exports.get = async (req, res) => {
  const v = await vehicles.findById(parse('vehicle', req.params.id));
  vehicles.guardOwner(v, req.user);
  res.json({ vehicle: S.vehicle(v) });
};

exports.create = async (req, res) => {
  const b = req.body || {};
  const ownerId = req.user.role === 'admin' ? parse('user', b.ownerId) : req.user.id;     // users can only register for themselves
  if (req.user.role !== 'admin' && b.ownerId && parse('user', b.ownerId) !== req.user.id) throw forbidden('You can only register vehicles for yourself');
  const owner = await users.findById(ownerId);
  if (!owner || !owner.is_active || owner.account_role === 'admin') throw badRequest('Unknown owner');
  const v = await vehicles.create({ ownerId, plate: V.plate(b.plate), kind: V.kind(b.kind), color: V.color(b.color || '#e63946'), photo: V.photo(b.photo) });
  res.status(201).json({ vehicle: S.vehicle(v) });
};

exports.update = async (req, res) => {
  const b = req.body || {}, f = {};
  if (b.plate !== undefined) f.plate = V.plate(b.plate);
  if (b.kind !== undefined) f.kind = V.kind(b.kind);
  if (b.color !== undefined) f.color = V.color(b.color);
  if (b.photo !== undefined) f.photo = V.photo(b.photo);       // null / '' clears the photo
  res.json({ vehicle: S.vehicle(await vehicles.update(parse('vehicle', req.params.id), req.user, f)) });
};

exports.remove = async (req, res) => { await vehicles.remove(parse('vehicle', req.params.id), req.user); res.json({ ok: true }); };
