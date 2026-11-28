// DEMO payments. Mounted after `authenticate`, so every route needs a valid JWT cookie.
const r = require('express').Router();
const c = require('../controllers/paymentController');
const { asyncHandler: h } = require('../middleware/error');
const { requireRole } = require('../middleware/auth');
r.get('/', requireRole('admin'), h(c.all));                        // all users' transactions
r.get('/my', requireRole('user'), h(c.mine));                      // own dues + history
r.post('/initiate', requireRole('user'), h(c.initiate));
r.post('/collect', requireRole('admin'), h(c.collect));            // cash for an unpaid exit
r.post('/:txnId/confirm', requireRole('user'), h(c.confirm));      // owner only (checked in model)
r.get('/:txnId/receipt', h(c.receipt));                            // owner or admin (checked in controller)
module.exports = r;
