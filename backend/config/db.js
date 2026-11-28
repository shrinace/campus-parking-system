const mysql = require('mysql2/promise');
const config = require('./index');

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  timezone: 'Z',          // all DATETIME values are stored/read as UTC
  decimalNumbers: true,   // DECIMAL → JS number
  charset: 'utf8mb4',
});

/** Run fn(conn) inside a transaction. Retries on deadlock / lock-wait timeout. */
async function withTx(fn, attempts = 3) {
  for (let i = 1; ; i++) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}
      if ((err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT') && i < attempts) continue;
      throw err;
    } finally {
      conn.release();
    }
  }
}

const query = async (sql, params = [], conn = pool) => (await conn.query(sql, params))[0];
const one = async (sql, params = [], conn = pool) => (await query(sql, params, conn))[0] || null;

module.exports = { pool, withTx, query, one };
