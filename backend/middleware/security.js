const { HttpError } = require('../utils/errors');

function headers(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/** CSRF defence (with SameSite=strict cookies): every state-changing request must carry a custom header,
 *  which a cross-site form or <img> cannot set. The frontend's fetch wrapper adds it. */
function requireFetchHeader(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'fetch') return next(new HttpError(403, 'Missing request header'));
  next();
}

/** Tiny in-memory limiter for login / register (per IP). */
function rateLimit({ windowMs = 15 * 60 * 1000, max = 20 } = {}) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, windowMs).unref();
  return (req, _res, next) => {
    const now = Date.now(), k = req.ip;
    let h = hits.get(k);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(k, h); }
    if (++h.n > max) return next(new HttpError(429, 'Too many attempts — try again later'));
    next();
  };
}
module.exports = { headers, requireFetchHeader, rateLimit };
