const { query, one } = require('../config/db');
const config = require('../config');
const { localDayStart } = require('../utils/time');
const parkingModel = require('./parkingModel');
const sessionModel = require('./sessionModel');

const OFF = () => config.tzOffsetMinutes;
const PAID = "p.status = 'paid'";

async function today(userId = null) {
  const start = localDayStart();
  if (userId) return null;
  const [e, x, rev] = await Promise.all([
    one('SELECT COUNT(*) AS n FROM parking_sessions WHERE entry_time >= ?', [start]),
    one('SELECT COUNT(*) AS n FROM parking_sessions WHERE exit_time >= ?', [start]),   // exits, paid or not
    one(`SELECT COALESCE(SUM(p.amount),0) AS revenue FROM payments p WHERE ${PAID} AND p.paid_at >= ?`, [start]),
  ]);
  const c = await parkingModel.counts();
  return { entries: Number(e.n), completed: Number(x.n), revenue: Number(rev.revenue), occupancy: c.total ? Math.round(c.occupied / c.total * 100) : 0 };
}

async function summary() {
  const [tot, byType, byZone, t] = await Promise.all([
    one(`SELECT COUNT(*) AS n, COALESCE(SUM(p.amount),0) AS revenue FROM payments p WHERE ${PAID}`),
    query(`SELECT v.vehicle_type AS k, COUNT(*) AS n, SUM(p.amount) AS revenue FROM payments p
           JOIN parking_sessions s ON s.id = p.session_id JOIN vehicles v ON v.id = s.vehicle_id WHERE ${PAID} GROUP BY v.vehicle_type ORDER BY k`),
    query(`SELECT z.code AS k, COUNT(*) AS n, SUM(p.amount) AS revenue FROM payments p
           JOIN parking_sessions s ON s.id = p.session_id JOIN parking_spaces sp ON sp.id = s.space_id JOIN parking_zones z ON z.id = sp.zone_id
           WHERE ${PAID} GROUP BY z.code ORDER BY k`),
    today(),
  ]);
  const total = Number(tot.revenue), n = Number(tot.n);
  const fix = r => ({ key: r.k, sessions: Number(r.n), revenue: Number(r.revenue) });
  return { today: t, totalRevenue: total, completedSessions: n, averageFee: n ? Math.round(total / n) : 0, byType: byType.map(fix), byZone: byZone.map(fix) };
}

const rangeDefaults = (from, to) => {
  const end = to ? new Date(to) : new Date(Date.now() + 86400000);
  const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86400000);
  return [start, end];
};
async function daily(from, to) {
  const [a, b] = rangeDefaults(from, to);
  const rows = await query(`SELECT DATE_FORMAT(DATE_ADD(p.paid_at, INTERVAL ? MINUTE), '%Y-%m-%d') AS period, COUNT(*) AS sessions, SUM(p.amount) AS revenue
                            FROM payments p WHERE ${PAID} AND p.paid_at >= ? AND p.paid_at < ? GROUP BY period ORDER BY period DESC`, [OFF(), a, b]);
  return rows.map(r => ({ period: r.period, sessions: Number(r.sessions), revenue: Number(r.revenue) }));
}
async function monthly(year) {
  const y = Number(year) || new Date().getUTCFullYear();
  const a = new Date(Date.UTC(y, 0, 1) - OFF() * 60000), b = new Date(Date.UTC(y + 1, 0, 1) - OFF() * 60000);
  const rows = await query(`SELECT DATE_FORMAT(DATE_ADD(p.paid_at, INTERVAL ? MINUTE), '%Y-%m') AS period, COUNT(*) AS sessions, SUM(p.amount) AS revenue
                            FROM payments p WHERE ${PAID} AND p.paid_at >= ? AND p.paid_at < ? GROUP BY period ORDER BY period`, [OFF(), a, b]);
  return rows.map(r => ({ period: r.period, sessions: Number(r.sessions), revenue: Number(r.revenue) }));
}

/** Rows for the CSV export (all sessions, newest first). */
function exportRows() {
  return query(`SELECT s.id, v.plate, v.vehicle_type, z.code AS zone, sp.number AS space_number, s.entry_time, s.exit_time, s.duration_minutes,
                  s.fee, s.status, p.method, u.name AS owner
                FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id JOIN users u ON u.id = v.owner_id
                JOIN parking_spaces sp ON sp.id = s.space_id JOIN parking_zones z ON z.id = sp.zone_id
                LEFT JOIN payments p ON p.session_id = s.id ORDER BY s.entry_time DESC`);
}
module.exports = { today, summary, daily, monthly, exportRows, transactions: sessionModel.transactions };
