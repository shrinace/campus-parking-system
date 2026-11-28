// The existing UI uses prefixed string ids (U1, V1, T100). The API keeps that style:
// U = user, V = vehicle, R = reservation ticket, S = parking-session ticket. Space ids are codes like "A3".
const { badRequest } = require('./errors');
const PREFIX = { user: 'U', vehicle: 'V', reservation: 'R', session: 'S' };

const fmt = (kind, n) => PREFIX[kind] + n;
function parse(kind, value) {
  const m = new RegExp('^' + PREFIX[kind] + '?(\\d{1,10})$', 'i').exec(String(value ?? '').trim());
  if (!m) throw badRequest('Invalid ' + kind + ' id');
  return Number(m[1]);
}
function parseSpaceCode(value) {
  const m = /^([A-Za-z])(\d{1,5})$/.exec(String(value ?? '').trim());
  if (!m) throw badRequest('Invalid space id');
  return { zone: m[1].toUpperCase(), number: Number(m[2]) };
}
module.exports = { fmt, parse, parseSpaceCode };
