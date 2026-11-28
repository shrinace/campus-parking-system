const { one } = require('../config/db');

/** Open (active) session / reservation of a vehicle. Call inside a transaction after locking the vehicle row. */
async function openFor(conn, vehicleId) {
  const session = await one("SELECT s.id, s.space_id FROM parking_sessions s WHERE s.vehicle_id = ? AND s.status = 'active'", [vehicleId], conn);
  const reservation = await one("SELECT r.id, r.space_id FROM reservations r WHERE r.vehicle_id = ? AND r.status = 'active'", [vehicleId], conn);
  return { session, reservation };
}

/** Find a parking space by code ({zone:'A', number:3}). lock=true → SELECT … FOR UPDATE OF s (MySQL 8+): locks only the space row. */
function spaceByCode(conn, { zone, number }, lock = false) {
  return one(`SELECT s.id, s.number, s.status, s.is_active, z.code AS zone_code, z.vehicle_type, z.hourly_rate
              FROM parking_spaces s JOIN parking_zones z ON z.id = s.zone_id
              WHERE z.code = ? AND s.number = ?${lock ? ' FOR UPDATE OF s' : ''}`, [zone, number], conn);
}
const codeOf = sp => sp.zone_code + sp.number;
module.exports = { openFor, spaceByCode, codeOf };
