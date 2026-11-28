const { query, one, withTx } = require('../config/db');
const { conflict, notFound, forbidden } = require('../utils/errors');
const { fmt } = require('../utils/ids');
const { openFor, spaceByCode, codeOf } = require('./shared');
const { guardOwner } = require('./vehicleModel');

const BASE = `SELECT r.id, r.user_id, r.vehicle_id, r.status, r.reserved_at, z.code AS zone_code, sp.number AS space_number
              FROM reservations r JOIN parking_spaces sp ON sp.id = r.space_id JOIN parking_zones z ON z.id = sp.zone_id`;

/** Reservation rows (excluding ones already converted to a parking session — those show up as the session). */
function listRows({ userId = null, onlyOpen = false, closedLimit = 300 } = {}) {
  const u = userId ? ' AND r.user_id = ?' : '', p = userId ? [userId] : [];
  return Promise.all([
    query(`${BASE} WHERE r.status = 'active'${u} ORDER BY r.reserved_at`, p),
    onlyOpen ? [] : query(`${BASE} WHERE r.status IN ('cancelled','expired')${u} ORDER BY r.reserved_at DESC LIMIT ?`, [...p, closedLimit]),
  ]).then(([a, b]) => [...a, ...b]);
}
const findRow = async id => one(`${BASE} WHERE r.id = ?`, [id]);

function create(actor, vehicleId, spaceRef) {
  return withTx(async c => {
    const v = await one('SELECT id, owner_id, vehicle_type, is_active FROM vehicles WHERE id = ? FOR UPDATE', [vehicleId], c);
    guardOwner(v, actor);
    const open = await openFor(c, v.id);                                   // no duplicate active sessions / reservations per vehicle
    if (open.session) throw conflict('This vehicle is already parked');
    if (open.reservation) throw conflict('This vehicle already has an active reservation');
    const mine = await one("SELECT id FROM reservations WHERE user_id = ? AND status = 'active' LIMIT 1", [v.owner_id], c);
    if (mine) throw conflict('This user already has an active reservation — only one vehicle can be reserved at a time');
    const sp = await spaceByCode(c, spaceRef, true);                       // row lock → concurrent bookings of one bay serialise here
    if (!sp || !sp.is_active) throw notFound('Unknown space');
    if (sp.vehicle_type !== v.vehicle_type) throw conflict(`Space ${codeOf(sp)} is in the ${sp.vehicle_type} zone — ${v.vehicle_type} vehicles cannot use it`);
    if (sp.status !== 'available') throw conflict(`Space ${codeOf(sp)} is not available`);
    const [r] = await c.query("INSERT INTO reservations (user_id, vehicle_id, space_id, status, reserved_at) VALUES (?,?,?, 'active', ?)", [v.owner_id, v.id, sp.id, new Date()]);
    await query("UPDATE parking_spaces SET status = 'reserved' WHERE id = ?", [sp.id], c);
    return r.insertId;
  }).then(findRow);
}

function cancel(actor, id) {
  return withTx(async c => {
    const r = await one('SELECT id, user_id, space_id, status FROM reservations WHERE id = ? FOR UPDATE', [id], c);
    if (!r) throw notFound('Unknown ticket');
    if (actor.role !== 'admin' && r.user_id !== actor.id) throw forbidden('You can only manage your own vehicles and reservations');
    if (r.status !== 'active') throw conflict('Only an active reservation can be cancelled');
    await query("UPDATE reservations SET status = 'cancelled', closed_at = ? WHERE id = ?", [new Date(), id], c);
    await query("UPDATE parking_spaces SET status = 'available' WHERE id = ? AND status = 'reserved'", [r.space_id], c);
  });
}

/** Gate/admin: the vehicle arrives and takes its reserved bay → reservation becomes a parking session. */
function start(id) {
  return withTx(async c => {
    const r = await one('SELECT id, vehicle_id, space_id, status FROM reservations WHERE id = ? FOR UPDATE', [id], c);
    if (!r) throw notFound('Unknown ticket');
    if (r.status !== 'active') throw conflict('This ticket is not an active reservation');
    const act = await one("SELECT id FROM parking_sessions WHERE vehicle_id = ? AND status = 'active'", [r.vehicle_id], c);
    if (act) throw conflict('Vehicle already parked');
    const now = new Date();
    await query("UPDATE reservations SET status = 'converted', closed_at = ? WHERE id = ?", [now, id], c);
    await query("UPDATE parking_spaces SET status = 'occupied' WHERE id = ?", [r.space_id], c);
    const [s] = await c.query("INSERT INTO parking_sessions (vehicle_id, space_id, reservation_id, entry_time, status) VALUES (?,?,?,?, 'active')", [r.vehicle_id, r.space_id, id, now]);
    return s.insertId;
  });
}
module.exports = { listRows, findRow, create, cancel, start };
