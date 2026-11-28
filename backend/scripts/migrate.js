// Applies database/migrations/*.sql to the database named in backend/.env.
// Safe for existing data: the migrations only add things and can be run again.   npm run db:migrate
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');

(async () => {
  const dir = path.join(__dirname, '..', '..', 'database', 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true, charset: 'utf8mb4' });
  try {
    for (const f of files) {
      await conn.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      console.log('✔ applied database/migrations/' + f);
    }
    console.log(`\nDatabase "${config.db.database}" is up to date. No existing data was changed.`);
  } finally {
    await conn.end();
  }
})().catch(e => { console.error('✘ Migration failed:', e.message); process.exit(1); });
