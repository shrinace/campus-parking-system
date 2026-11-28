const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const env = process.env;
const config = {
  port: Number(env.PORT) || 3000,
  isProd: env.NODE_ENV === 'production',
  db: {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT) || 3306,
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'campus_parking',
  },
  jwtSecret: env.JWT_SECRET,
  jwtExpiresHours: Number(env.JWT_EXPIRES_HOURS) || 8,
  cookieName: 'scpms_token',
  tzOffsetMinutes: Number.isFinite(Number(env.TZ_OFFSET_MINUTES)) && env.TZ_OFFSET_MINUTES !== undefined ? Number(env.TZ_OFFSET_MINUTES) : 330,
  defaultRates: { 'Two-Wheeler': Number(env.RATE_TWO_WHEELER) || 10, 'Four-Wheeler': Number(env.RATE_FOUR_WHEELER) || 20 },
  frontendDir: path.join(__dirname, '..', '..', 'frontend'),
};

config.assertSecure = () => {
  if (!config.jwtSecret || config.jwtSecret.length < 32 || /change_me/i.test(config.jwtSecret))
    throw new Error('JWT_SECRET is missing or too weak. Set a random value of 32+ characters in backend/.env');
};
module.exports = config;
