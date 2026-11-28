const bcrypt = require('bcryptjs');
const users = require('../models/userModel');
const S = require('../utils/serialize');
const V = require('../utils/validate');
const { parse } = require('../utils/ids');
const { forbidden, notFound, conflict } = require('../utils/errors');

const isSelf = (req, id) => req.user.id === id;

exports.list = async (_req, res) => res.json({ users: (await users.listCustomers()).map(S.user) });

exports.get = async (req, res) => {
  const id = parse('user', req.params.id);
  if (req.user.role !== 'admin' && !isSelf(req, id)) throw forbidden('You can only view your own account');
  const row = await users.findById(id);
  if (!row) throw notFound('User not found');
  res.json({ user: S.user(row) });
};

exports.create = async (req, res) => {          // admin registers a user (email + initial password required now that accounts can log in)
  const b = req.body || {};
  const row = await users.create({ name: V.str(b.name, 'Full name'), email: V.email(b.email), passwordHash: await bcrypt.hash(V.password(b.password), 10),
    category: V.category(b.role || b.category), contact: String(b.contact || '').trim().slice(0, 100) });
  res.status(201).json({ user: S.user(row) });
};

exports.update = async (req, res) => {
  const id = parse('user', req.params.id), b = req.body || {}, f = {};
  const admin = req.user.role === 'admin';
  if (!admin && !isSelf(req, id)) throw forbidden('You can only edit your own account');
  if (b.name !== undefined) f.name = V.str(b.name, 'Name');
  if (b.contact !== undefined) f.contact = String(b.contact).trim().slice(0, 100);
  if (admin) {                                   // only admins may change role label / email / reset password
    if (b.role !== undefined || b.category !== undefined) f.category = V.category(b.role || b.category);
    if (b.email !== undefined) f.email = V.email(b.email);
    if (b.password !== undefined) f.passwordHash = await bcrypt.hash(V.password(b.password), 10);
  }
  res.json({ user: S.user(await users.update(id, f)) });
};

exports.remove = async (req, res) => {
  const id = parse('user', req.params.id);
  if (isSelf(req, id)) throw conflict('You cannot remove your own account');
  const row = await users.findById(id);
  if (row && row.account_role === 'admin') throw forbidden('Administrator accounts cannot be removed here');
  await users.remove(id);
  res.json({ ok: true });
};
