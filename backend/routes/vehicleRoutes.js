const r = require('express').Router();
const c = require('../controllers/vehicleController');
const { asyncHandler: h } = require('../middleware/error');
r.get('/', h(c.list));
r.post('/', h(c.create));
r.get('/:id', h(c.get));
r.put('/:id', h(c.update));
r.delete('/:id', h(c.remove));
module.exports = r;
