const r = require('express').Router();
const c = require('../controllers/sessionController');
const { asyncHandler: h } = require('../middleware/error');
const { requireRole } = require('../middleware/auth');
r.get('/', h(c.list));
r.post('/entry', requireRole('admin'), h(c.entry));
r.get('/:id/estimate', h(c.estimate));
r.post('/:id/checkout', requireRole('admin'), h(c.checkout));
module.exports = r;
