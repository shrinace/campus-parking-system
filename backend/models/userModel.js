const { query, one, withTx } = require('../config/db');
const { conflict, notFound } = require('../utils/errors');

const COLS = 'id, name, email, password_hash, account_role, category, contact, is_active';
const findByEmail = (email, conn) => one(`SELECT ${COLS} FROM users WHERE email = ?`, [email], conn);
const findById = (id, conn) => one(`SELECT ${COLS} FROM users WHERE id = ?`, [id], conn);
const listCustomers = () => query(`SELECT ${COLS} FROM users WHERE account_role = 'user' ORDER BY id`);

async function create({ name, email, passwordHash, role = 'user', category = 'Student', contact = '' }) {
  const [r] = await require('../config/db').pool.query(
    'INSERT INTO users (name, email, password_hash, account_role, category, contact) VALUES (?,?,?,?,?,?)',
    [name, email, passwordHash, role, category, contact]);
  return findById(r.insertId);
}

async function update(id, fields) {
  const allowed = { name: 'name', category: 'category', contact: 'contact', email: 'email', passwordHash: 'password_hash' };
  const sets = [], vals = [];
  for (const [k, col] of Object.entries(allowed)) if (fields[k] !== undefined) { sets.push(col + ' = ?'); vals.push(fields[k]); }
  if (!sets.length) return findById(id);
  const r = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ? AND is_active = 1`, [...vals, id]);
  if (!r.affectedRows) throw notFound('User not found');
  return findById(id);
}

/** Soft-delete a user and their vehicles (history in sessions/reservations/payments is preserved). */
function remove(id) {
  return withTx(async c => {
    const u = await one('SELECT id, is_active, account_role FROM users WHERE id = ? FOR UPDATE', [id], c);
    if (!u || !u.is_active) throw notFound('Unknown user');
    const s = await one(`SELECT 1 AS x FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id WHERE v.owner_id = ? AND s.status = 'active' LIMIT 1`, [id], c);
    const r = await one("SELECT 1 AS x FROM reservations WHERE user_id = ? AND status = 'active' LIMIT 1", [id], c);
    if (s || r) throw conflict('Cannot remove — this user has an active session or reservation');
    const due = await one(`SELECT 1 AS x FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id
                           WHERE v.owner_id = ? AND s.status = 'completed' AND s.fee > 0
                             AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.session_id = s.id) LIMIT 1`, [id], c);
    if (due) throw conflict('Cannot remove — this user has unpaid parking fees (see the Payments tab)');
    await query('UPDATE vehicles SET is_active = 0 WHERE owner_id = ?', [id], c);
    await query('UPDATE users SET is_active = 0 WHERE id = ?', [id], c);
  });
}
module.exports = { findByEmail, findById, listCustomers, create, update, remove };
