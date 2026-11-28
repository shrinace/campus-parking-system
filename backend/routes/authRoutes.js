const r = require('express').Router();
const c = require('../controllers/authController');
const { asyncHandler: h } = require('../middleware/error');
const { authenticate } = require('../middleware/auth');
const { rateLimit } = require('../middleware/security');

const limiter = rateLimit({ max: 20 });
r.post('/register', limiter, h(c.register));
r.post('/login', limiter, h(c.login));
r.post('/logout', c.logout);
r.get('/me', authenticate, c.profile);
r.get('/profile', authenticate, c.profile);
r.put('/profile', authenticate, h(c.updateProfile));
module.exports = r;
