const jwt = require('jsonwebtoken');
const config = require('../config');
const { one } = require('../config/db');
const { unauthorized, forbidden } = require('../utils/errors');

const cookieOptions = () => ({
  httpOnly: true,                       // not readable from JavaScript
  sameSite: 'strict',
  secure: config.isProd,                // set NODE_ENV=production behind HTTPS
  maxAge: config.jwtExpiresHours * 3600 * 1000,
  path: '/',
});
const signToken = user => jwt.sign({ sub: user.id, role: user.account_role }, config.jwtSecret, { expiresIn: config.jwtExpiresHours + 'h' });
const setAuthCookie = (res, user) => res.cookie(config.cookieName, signToken(user), cookieOptions());
const clearAuthCookie = res => res.clearCookie(config.cookieName, { ...cookieOptions(), maxAge: undefined });

/** Verifies the JWT cookie and re-loads the account (so removed users lose access immediately). */
async function authenticate(req, _res, next) {
  try {
    const token = req.cookies && req.cookies[config.cookieName];
    if (!token) throw unauthorized();
    let payload;
    try { payload = jwt.verify(token, config.jwtSecret); } catch (_) { throw unauthorized('Session expired — please sign in again'); }
    const u = await one('SELECT id, name, email, account_role, category, contact, is_active FROM users WHERE id = ?', [payload.sub]);
    if (!u || !u.is_active) throw unauthorized('Account not available');
    req.user = { id: u.id, name: u.name, email: u.email, role: u.account_role, row: u };
    next();
  } catch (e) { next(e); }
}
const requireRole = (...roles) => (req, _res, next) => (roles.includes(req.user.role) ? next() : next(forbidden()));

module.exports = { authenticate, requireRole, setAuthCookie, clearAuthCookie };
