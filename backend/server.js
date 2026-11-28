const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { pool } = require('./config/db');
const { authenticate } = require('./middleware/auth');
const { headers, requireFetchHeader } = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/error');

config.assertSecure();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(headers);
app.use(express.json({ limit: '2mb' }));          // vehicle photos arrive as resized data-URLs
app.use(cookieParser());

const api = express.Router();
api.use(requireFetchHeader);
api.get('/health', async (_req, res, next) => { try { await pool.query('SELECT 1'); res.json({ ok: true, db: 'connected' }); } catch (e) { next(e); } });
api.use('/auth', require('./routes/authRoutes'));
api.use(authenticate);                             // everything below requires a valid JWT cookie
api.use('/users', require('./routes/userRoutes'));
api.use('/vehicles', require('./routes/vehicleRoutes'));
api.use('/', require('./routes/parkingRoutes'));   // /zones, /spaces, /spaces/availability
api.use('/reservations', require('./routes/reservationRoutes'));
api.use('/sessions', require('./routes/sessionRoutes'));
api.use('/dashboard', require('./routes/dashboardRoutes'));
api.use('/reports', require('./routes/reportRoutes'));
api.use('/payments', require('./routes/paymentRoutes'));  // demo payments (no real money)
app.use('/api', api, notFound);

app.use(express.static(config.frontendDir, { index: 'index.html', setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));
app.use(errorHandler);

pool.query('SELECT 1').then(() => pool.query('SELECT 1 FROM payment_transactions LIMIT 1')).then(() => {
  app.listen(config.port, () => console.log(`Smart Campus Parking running at http://localhost:${config.port}  (database: ${config.db.database})`));
}).catch(e => {
  if (e.code === 'ER_NO_SUCH_TABLE') {
    console.error('The payment table is missing. Run this once (your data is kept):  npm run db:migrate');
  } else {
    console.error('Cannot connect to MySQL:', e.message);
    console.error('Check DB_* values in backend/.env and that MySQL is running.');
  }
  process.exit(1);
});
