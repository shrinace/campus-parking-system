const bcrypt = require('bcryptjs');
const users = require('../models/userModel');
const S = require('../utils/serialize');
const V = require('../utils/validate');
const { fmt } = require('../utils/ids');
const { unauthorized, forbidden, conflict } = require('../utils/errors');
const { setAuthCookie, clearAuthCookie } = require('../middleware/auth');

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-0', 10);   // keeps login timing similar for unknown emails
const me = r => ({ id: fmt('user', r.id), name: r.name, email: r.email, role: r.account_role, category: r.category, contact: r.contact || '' });

exports.register = async (req, res) => {          // self-registration always creates a normal (non-admin) user
  const b = req.body || {};
  const row = await users.create({
    name: V.str(b.name, 'Name'), email: V.email(b.email), passwordHash: await bcrypt.hash(V.password(b.password), 10),
    category: V.category(b.category || 'Student'), contact: String(b.contact || '').trim().slice(0, 100),
  });
  setAuthCookie(res, row);
  res.status(201).json({ user: me(row) });
};

exports.login = async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
  const row = email ? await users.findByEmail(email) : null;
  const ok = await bcrypt.compare(pw, row ? row.password_hash : DUMMY_HASH);
  if (!row || !ok || !row.is_active) throw unauthorized('Incorrect email or password');
  if (b.as === 'admin' && row.account_role !== 'admin') throw forbidden('This account is not an administrator');
  if (b.as === 'user' && row.account_role === 'admin') throw forbidden('Administrators must use the Admin Login tab');
  setAuthCookie(res, row);
  res.json({ user: me(row) });
};

exports.logout = (_req, res) => { clearAuthCookie(res); res.json({ ok: true }); };

exports.profile = (req, res) => res.json({ user: me(req.user.row) });

exports.updateProfile = async (req, res) => {
  const b = req.body || {}, f = {};
  if (b.name !== undefined) f.name = V.str(b.name, 'Name');
  if (b.contact !== undefined) f.contact = String(b.contact).trim().slice(0, 100);
  if (b.newPassword !== undefined) {
    const row = await users.findById(req.user.id);
    if (!(await bcrypt.compare(String(b.currentPassword || ''), row.password_hash))) throw unauthorized('Current password is incorrect');
    f.passwordHash = await bcrypt.hash(V.password(b.newPassword), 10);
  }
  res.json({ user: me(await users.update(req.user.id, f)) });
};
