const r = require('express').Router();
const c = require('../controllers/userController');
const { asyncHandler: h } = require('../middleware/error');
const { requireRole } = require('../middleware/auth');

r.get('/', requireRole('admin'), h(c.list));
r.post('/', requireRole('admin'), h(c.create));
r.get('/:id', h(c.get));                         // admin, or the user themself (checked in controller)
r.put('/:id', h(c.update));
r.delete('/:id', requireRole('admin'), h(c.remove));
module.exports = r;
