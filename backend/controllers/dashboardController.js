const users = require('../models/userModel');
const vehicles = require('../models/vehicleModel');
const parking = require('../models/parkingModel');
const sessions = require('../models/sessionModel');
const reports = require('../models/reportModel');
const S = require('../utils/serialize');
const { fmt } = require('../utils/ids');

/** One call that hydrates a dashboard page. Users receive only their own records plus anonymised bay occupancy. */
exports.bootstrap = async (req, res) => {
  const admin = req.user.role === 'admin', uid = admin ? null : req.user.id;
  const [urows, vrows, spaces, txs, zones, rates, today] = await Promise.all([
    admin ? users.listCustomers() : [req.user.row],
    admin ? vehicles.listAll() : vehicles.listByOwner(req.user.id),
    parking.listSpaces({ isAdmin: admin, userId: req.user.id }),
    sessions.transactions({ userId: uid }),
    parking.listZones(), parking.rates(), admin ? reports.today() : null,
  ]);
  res.json({
    me: { role: req.user.role, userId: fmt('user', req.user.id), name: req.user.name },
    users: urows.map(S.user), vehicles: vrows.map(S.vehicle),
    spaces: spaces.map(x => S.space(x.row, x.occ)), transactions: txs,
    zones: zones.map(S.zone), rates, today,
  });
};

exports.admin = async (_req, res) => {
  const [counts, today, tx] = await Promise.all([parking.counts(), reports.today(), sessions.transactions({ closedLimit: 6 })]);
  res.json({ counts, today, recent: tx.slice(-6).reverse() });
};

exports.user = async (req, res) => {
  const [counts, tx, vrows] = await Promise.all([parking.counts(), sessions.transactions({ userId: req.user.id, closedLimit: 100 }), vehicles.listByOwner(req.user.id)]);
  const live = vrows.filter(v => v.is_active);
  res.json({ counts, vehicles: live.length, reservation: tx.find(t => t.status === 'reserved') || null,
    parked: tx.filter(t => t.status === 'active'), recent: tx.slice(-6).reverse(),
    paid: tx.filter(t => t.status === 'completed' && t.paymentMethod).reduce((s, t) => s + t.fee, 0) });
};
