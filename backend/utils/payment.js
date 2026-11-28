// Pure helpers for the DEMO payment system (unit-tested in scripts/test-logic.js).
const crypto = require('crypto');
const config = require('../config');
const { badRequest } = require('./errors');

const METHODS = { upi: 'UPI', phonepe: 'PhonePe', gpay: 'Google Pay', card: 'Credit/Debit Card' };
const COUNTER_LABELS = { cash: 'Cash (counter)', upi: 'UPI (counter)', card: 'Card (counter)', wallet: 'Wallet (counter)' };
const STATUSES = ['pending', 'successful', 'failed'];

const method = v => {
  if (typeof v !== 'string' || !Object.prototype.hasOwnProperty.call(METHODS, v)) throw badRequest('Choose a payment method: UPI, PhonePe, Google Pay or Card');
  return v;
};
/** PhonePe and Google Pay are UPI apps; the existing `payments` table stores them as 'upi'. */
const ledgerMethod = m => (m === 'card' ? 'card' : 'upi');
const methodLabel = (m, source) => (m ? (source === 'online' ? METHODS[m] : COUNTER_LABELS[m]) || m : '—');

/** DEMO-YYYYMMDD-XXXXXXXXXXXX (date in campus time, 48 random bits; also UNIQUE in the database). */
function newTransactionId(now = new Date(), offsetMin = config.tzOffsetMinutes) {
  const day = new Date(now.getTime() + offsetMin * 60000).toISOString().slice(0, 10).replace(/-/g, '');
  return `DEMO-${day}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}
const counterId = paymentId => 'CTR-' + String(paymentId).padStart(6, '0');
function transactionId(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!/^(DEMO-\d{8}-[0-9A-F]{12}|CTR-\d{6,10})$/.test(s)) throw badRequest('Invalid transaction id');
  return s;
}
/** True only when `value` is a real number equal to the expected rupee amount (compared in paise). */
const sameAmount = (value, expected) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value * 100 - Number(expected) * 100) < 1e-6;

/** 'YYYY-MM-DD' (campus date) → UTC instant of that day's local midnight; plusDays=1 gives the exclusive end. */
function localDate(v, plusDays = 0, offsetMin = config.tzOffsetMinutes) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || +m[1] < 2000 || new Date(t).toISOString().slice(0, 10) !== v) throw badRequest('Dates must look like YYYY-MM-DD');
  return new Date(t + plusDays * 86400000 - offsetMin * 60000);
}
module.exports = { METHODS, STATUSES, method, ledgerMethod, methodLabel, newTransactionId, counterId, transactionId, sameAmount, localDate };
