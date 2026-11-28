const { query, one, withTx } = require('../config/db');
const config = require('../config');
const { conflict, notFound, badRequest } = require('../utils/errors');
const { fmt } = require('../utils/ids');
const { spaceByCode } = require('./shared');

const listZones = () => query('SELECT id, code, vehicle_type, hourly_rate FROM parking_zones ORDER BY code');

/** All active spaces with their current occupant. Other users' vehicles are reduced to {status, vehicleType}. */
async function listSpaces(viewer) {            // viewer = {isAdmin, userId}
  const spaces = await query(`SELECT s.id, s.number, s.status, z.code AS zone_code, z.vehicle_type
                              FROM parking_spaces s JOIN parking_zones z ON z.id = s.zone_id
                              WHERE s.is_active = 1 ORDER BY z.code, s.number`);
  const sess = await query(`SELECT s.id, s.space_id, v.id AS vehicle_id, v.owner_id, v.vehicle_type
                            FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id WHERE s.status = 'active'`);
  const resv = await query(`SELECT r.id, r.space_id, v.id AS vehicle_id, v.owner_id, v.vehicle_type
                            FROM reservations r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.status = 'active'`);
  const occ = new Map();
  const add = (rows, kind, status) => rows.forEach(r => {
    const visible = viewer.isAdmin || r.owner_id === viewer.userId;
    occ.set(r.space_id, { status, vehicleType: r.vehicle_type, ...(visible ? { vehicleId: fmt('vehicle', r.vehicle_id), txId: fmt(kind, r.id) } : {}) });
  });
  add(sess, 'session', 'active'); add(resv, 'reservation', 'reserved');
  return spaces.map(s => ({ row: s, occ: occ.get(s.id) || null }));
}

async function availability() {
  return query(`SELECT z.code AS zone, z.vehicle_type, z.hourly_rate,
                  SUM(s.status = 'available') AS available, SUM(s.status = 'occupied') AS occupied,
                  SUM(s.status = 'reserved') AS reserved, SUM(s.status = 'maintenance') AS maintenance, COUNT(*) AS total
                FROM parking_zones z JOIN parking_spaces s ON s.zone_id = z.id AND s.is_active = 1
                GROUP BY z.id, z.code, z.vehicle_type, z.hourly_rate ORDER BY z.code`);
}

async function rates() {
  const out = {};
  (await listZones()).forEach(z => { if (!(z.vehicle_type in out)) out[z.vehicle_type] = z.hourly_rate; });
  return out;
}

function addSpace(zoneCode, number, vehicleType) {
  return withTx(async c => {
    let zone = await one('SELECT id, code, vehicle_type FROM parking_zones WHERE code = ? FOR UPDATE', [zoneCode], c);
    if (zone && zone.vehicle_type !== vehicleType) throw conflict(`Zone ${zoneCode} is a ${zone.vehicle_type} zone`);
    if (!zone) {
      const rate = config.defaultRates[vehicleType];
      const [r] = await c.query('INSERT INTO parking_zones (code, vehicle_type, hourly_rate) VALUES (?,?,?)', [zoneCode, vehicleType, rate]);
      zone = { id: r.insertId };
    }
    const ex = await one('SELECT id, is_active FROM parking_spaces WHERE zone_id = ? AND number = ? FOR UPDATE', [zone.id, number], c);
    if (ex && ex.is_active) throw conflict(`Space ${zoneCode}${number} already exists`);
    if (ex) await query("UPDATE parking_spaces SET is_active = 1, status = 'available' WHERE id = ?", [ex.id], c);   // re-activate a removed bay
    else await c.query('INSERT INTO parking_spaces (zone_id, number) VALUES (?,?)', [zone.id, number]);
    return zoneCode + number;
  });
}

function removeSpace(ref) {
  return withTx(async c => {
    const sp = await spaceByCode(c, ref, true);
    if (!sp || !sp.is_active) throw notFound('Unknown space');
    if (sp.status !== 'available' && sp.status !== 'maintenance') throw conflict('Cannot remove — space is ' + sp.status);
    await query('UPDATE parking_spaces SET is_active = 0 WHERE id = ?', [sp.id], c);   // soft delete: past sessions keep their reference
  });
}

/** Admin override: take a free space out of service, or put it back. */
function setStatus(ref, status) {
  if (!['available', 'maintenance'].includes(status)) throw badRequest("Status can only be set to 'available' or 'maintenance'");
  return withTx(async c => {
    const sp = await spaceByCode(c, ref, true);
    if (!sp || !sp.is_active) throw notFound('Unknown space');
    if (!['available', 'maintenance'].includes(sp.status)) throw conflict('Space is ' + sp.status + ' — check out or cancel first');
    await query('UPDATE parking_spaces SET status = ? WHERE id = ?', [status, sp.id], c);
    return { id: sp.zone_code + sp.number, status };
  });
}

async function counts() {
  const rows = await query("SELECT status, COUNT(*) AS n FROM parking_spaces WHERE is_active = 1 GROUP BY status");
  const c = { available: 0, occupied: 0, reserved: 0, maintenance: 0 };
  rows.forEach(r => { c[r.status] = Number(r.n); });
  c.total = c.available + c.occupied + c.reserved + c.maintenance;
  return c;
}
module.exports = { listZones, listSpaces, availability, rates, addSpace, removeSpace, setStatus, counts };
