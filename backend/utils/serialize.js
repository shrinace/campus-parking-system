const { fmt } = require('./ids');
const ms = d => (d ? new Date(d).getTime() : null);
const KIND_TYPE = { hatch: 'Four-Wheeler', suv: 'Four-Wheeler', scooter: 'Two-Wheeler', bike: 'Two-Wheeler' };

const user = r => ({ id: fmt('user', r.id), name: r.name, email: r.email, role: r.category, contact: r.contact || '—',
  isAdmin: r.account_role === 'admin', removed: !r.is_active });

const vehicle = r => ({ id: fmt('vehicle', r.id), plate: r.plate, type: r.vehicle_type, ownerId: fmt('user', r.owner_id),
  kind: r.kind, color: r.color, ...(r.photo ? { photo: r.photo } : {}), removed: !r.is_active });

const space = (r, occ) => ({ id: r.zone_code + r.number, zone: r.zone_code, number: r.number, vehicleType: r.vehicle_type, status: r.status, ...(occ ? { occ } : {}) });

const zone = r => ({ code: r.code, vehicleType: r.vehicle_type, hourlyRate: r.hourly_rate });

// Unified "transaction" shape the UI already understands: status = reserved | active | completed | cancelled
const sessionTx = r => ({ id: fmt('session', r.id), vehicleId: fmt('vehicle', r.vehicle_id), spaceId: r.zone_code + r.space_number,
  entry: ms(r.entry_time), exit: ms(r.exit_time), fee: Number(r.fee) || 0, status: r.status, viaReservation: !!r.reservation_id,
  paymentMethod: r.pay_method || null });
const reservationTx = r => ({ id: fmt('reservation', r.id), vehicleId: fmt('vehicle', r.vehicle_id), spaceId: r.zone_code + r.space_number,
  entry: ms(r.reserved_at), exit: null, fee: 0, status: r.status === 'active' ? 'reserved' : 'cancelled', viaReservation: true });

module.exports = { user, vehicle, space, zone, sessionTx, reservationTx, KIND_TYPE };
