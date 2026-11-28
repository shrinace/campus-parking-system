const { query, one, withTx } = require('../config/db');
const { conflict, notFound, forbidden } = require('../utils/errors');
const { plateNorm } = require('../utils/validate');
const { KIND_TYPE } = require('../utils/serialize');
const { openFor } = require('./shared');

const COLS = 'id, owner_id, plate, kind, vehicle_type, color, photo, is_active';
const listAll = () => query(`SELECT ${COLS} FROM vehicles ORDER BY id`);
const listByOwner = ownerId => query(`SELECT ${COLS} FROM vehicles WHERE owner_id = ? ORDER BY id`, [ownerId]);
const findById = (id, conn) => one(`SELECT ${COLS} FROM vehicles WHERE id = ?`, [id], conn);

async function create({ ownerId, plate, kind, color, photo }) {
  const [r] = await require('../config/db').pool.query(
    'INSERT INTO vehicles (owner_id, plate, plate_norm, kind, vehicle_type, color, photo) VALUES (?,?,?,?,?,?,?)',
    [ownerId, plate, plateNorm(plate), kind, KIND_TYPE[kind], color, photo || null]);
  return findById(r.insertId);
}

/** actor = {id, role}. Non-admins may only touch their own vehicles. */
function guardOwner(v, actor) {
  if (!v || !v.is_active) throw notFound('Unknown vehicle');
  if (actor.role !== 'admin' && v.owner_id !== actor.id) throw forbidden('You can only manage your own vehicles and reservations');
}

function update(id, actor, { plate, kind, color, photo }) {
  return withTx(async c => {
    const v = await one(`SELECT ${COLS} FROM vehicles WHERE id = ? FOR UPDATE`, [id], c);
    guardOwner(v, actor);
    const sets = [], vals = [];
    if (plate !== undefined) { sets.push('plate = ?', 'plate_norm = ?'); vals.push(plate, plateNorm(plate)); }
    if (kind !== undefined && kind !== v.kind) {
      const open = await openFor(c, id);
      if ((open.session || open.reservation) && KIND_TYPE[kind] !== v.vehicle_type) throw conflict('Cannot change the vehicle class while it is parked or reserved');
      sets.push('kind = ?', 'vehicle_type = ?'); vals.push(kind, KIND_TYPE[kind]);
    }
    if (color !== undefined) { sets.push('color = ?'); vals.push(color); }
    if (photo !== undefined) { sets.push('photo = ?'); vals.push(photo); }
    if (sets.length) await query(`UPDATE vehicles SET ${sets.join(', ')} WHERE id = ?`, [...vals, id], c);
    return findById(id, c);
  });
}

function remove(id, actor) {
  return withTx(async c => {
    const v = await one(`SELECT ${COLS} FROM vehicles WHERE id = ? FOR UPDATE`, [id], c);
    guardOwner(v, actor);
    const open = await openFor(c, id);
    if (open.session || open.reservation) throw conflict('Cannot remove — this vehicle has an active session or reservation');
    await query('UPDATE vehicles SET is_active = 0 WHERE id = ?', [id], c);
  });
}
module.exports = { listAll, listByOwner, findById, create, update, remove, guardOwner };
