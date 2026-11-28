const r = require('express').Router();
const c = require('../controllers/dashboardController');
const { asyncHandler: h } = require('../middleware/error');
const { requireRole } = require('../middleware/auth');
r.get('/bootstrap', h(c.bootstrap));
r.get('/admin', requireRole('admin'), h(c.admin));
r.get('/user', requireRole('user'), h(c.user));
module.exports = r;
