// One-command database setup: runs database/schema.sql + seed.sql, then sets seed passwords.  (WARNING: schema.sql drops existing tables.)
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');
const setPasswords = require('./set-passwords');
const { pool } = require('../config/db');

(async () => {
  const { host, port, user, password } = config.db;
  const conn = await mysql.createConnection({ host, port, user, password, multipleStatements: true, charset: 'utf8mb4' });
  for (const f of ['schema.sql', 'seed.sql']) {
    await conn.query(fs.readFileSync(path.join(__dirname, '..', '..', 'database', f), 'utf8'));
    console.log('✔ ran database/' + f);
  }
  await conn.end();
  await setPasswords();
  console.log('✔ seed passwords set\n\nLogins:\n  admin@campus.edu / Admin@123\n  aisha@campus.edu / User@123  (also sharma@, imran@, guest@campus.edu)');
  await pool.end();
})().catch(e => { console.error('✘ Setup failed:', e.message); process.exit(1); });
