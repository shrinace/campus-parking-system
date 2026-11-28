const { badRequest } = require('./errors');
const KINDS = ['hatch', 'suv', 'scooter', 'bike'];
const CATEGORIES = ['Student', 'Faculty', 'Staff', 'Visitor'];

const str = (v, name, { min = 1, max = 100 } = {}) => {
  const s = String(v ?? '').trim();
  if (s.length < min) throw badRequest(name + ' is required');
  if (s.length > max) throw badRequest(name + ' is too long');
  return s;
};
const email = v => {
  const s = str(v, 'Email', { max: 150 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw badRequest('Enter a valid email address');
  return s;
};
const password = v => {
  const s = String(v ?? '');
  if (s.length < 8 || s.length > 72) throw badRequest('Password must be 8–72 characters');
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) throw badRequest('Password must contain a letter and a number');
  return s;
};
const category = v => { if (!CATEGORIES.includes(v)) throw badRequest('Choose a valid role'); return v; };
const plate = v => {
  const s = str(v, 'Plate number', { max: 20 }).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 -]{2,19}$/.test(s)) throw badRequest('Plate may contain only letters, digits, spaces and hyphens');
  return s;
};
const plateNorm = p => p.replace(/[\s-]/g, '');
const kind = v => { if (!KINDS.includes(v)) throw badRequest('Choose a vehicle type'); return v; };
const color = v => { const s = String(v ?? ''); if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw badRequest('Invalid colour'); return s; };
const photo = v => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) throw badRequest('Photo must be a JPEG/PNG/WebP image');
  if (v.length > 1_500_000) throw badRequest('Photo is too large');
  return v;
};
module.exports = { str, email, password, category, plate, plateNorm, kind, color, photo, KINDS, CATEGORIES };
