const { HttpError } = require('../utils/errors');

// Friendly messages for the database-level guards (see unique keys in schema.sql)
const DUP = {
  uq_users_email: 'That email is already registered',
  uq_vehicle_active_plate: 'A vehicle with that plate is already registered',
  uq_res_open_space: 'That space was just reserved by someone else',
  uq_res_open_vehicle: 'This vehicle already has an active reservation',
  uq_res_open_user: 'This user already has an active reservation — only one at a time',
  uq_sess_active_space: 'That space was just taken by another vehicle',
  uq_sess_active_vehicle: 'This vehicle is already parked',
  uq_space_zone_number: 'That parking space already exists',
  uq_pay_session: 'This session has already been paid',
  uq_ptx_open_session: 'A payment for this session is already in progress',
  uq_ptx_paid_session: 'This session has already been paid',
};

const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFound(req, _res, next) { next(new HttpError(404, 'Not found: ' + req.method + ' ' + req.path)); }

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  if (err && err.code === 'ER_DUP_ENTRY') {
    const key = Object.keys(DUP).find(k => String(err.sqlMessage).includes(k));
    return res.status(409).json({ error: key ? DUP[key] : 'Duplicate entry' });
  }
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
  console.error('[error]', err);
  res.status(500).json({ error: 'Internal server error' });
}
module.exports = { asyncHandler, notFound, errorHandler };
