// Replaces the '!' placeholder hashes in seed.sql with real bcrypt hashes. Leaves any already-changed password untouched.
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');

const ACCOUNTS = {
  'admin@campus.edu': 'Admin@123',
  'aisha@campus.edu': 'User@123', 'sharma@campus.edu': 'User@123', 'imran@campus.edu': 'User@123', 'guest@campus.edu': 'User@123',
};
async function setPasswords() {
  for (const [email, pw] of Object.entries(ACCOUNTS))
    await pool.query("UPDATE users SET password_hash = ? WHERE email = ? AND password_hash = '!'", [bcrypt.hashSync(pw, 10), email]);
}
module.exports = setPasswords;

if (require.main === module) {
  setPasswords().then(() => { console.log('Seed account passwords set.'); return pool.end(); })
    .catch(e => { console.error('Failed:', e.message); process.exit(1); });
}
