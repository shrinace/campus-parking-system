// Offline unit tests for the pure logic (no database needed):  npm run test:logic
const assert = require('assert');
const { calcFee } = require('../utils/fee');
const { localDayStart } = require('../utils/time');
const { parse, parseSpaceCode, fmt } = require('../utils/ids');
const V = require('../utils/validate');
const S = require('../utils/serialize');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ✔', name); };
const H = 3600000, t0 = new Date('2026-01-01T10:00:00Z');

t('fee: minimum 1 hour', () => assert.strictEqual(calcFee(t0, new Date(+t0 + 5 * 60000), 20).fee, 20));
t('fee: exactly 1h = 1 hour', () => assert.strictEqual(calcFee(t0, new Date(+t0 + H), 20).fee, 20));
t('fee: 61 min rounds up to 2 hours', () => assert.strictEqual(calcFee(t0, new Date(+t0 + 61 * 60000), 20).fee, 40));
t('fee: 2.4h two-wheeler = 3 x 10', () => assert.strictEqual(calcFee(t0, new Date(+t0 + 2.4 * H), 10).fee, 30));
t('fee: negative duration clamps to minimum', () => assert.strictEqual(calcFee(t0, new Date(+t0 - H), 10).fee, 10));
t('fee: reports minutes', () => assert.strictEqual(calcFee(t0, new Date(+t0 + 150 * 60000), 20).minutes, 150));
t('day start: IST (+330) at 2026-01-01T20:00Z is 2026-01-01T18:30Z', () =>
  assert.strictEqual(localDayStart(new Date('2026-01-01T20:00:00Z'), 330).toISOString(), '2026-01-01T18:30:00.000Z'));
t('day start: IST at 2026-01-01T10:00Z is 2025-12-31T18:30Z', () =>
  assert.strictEqual(localDayStart(new Date('2026-01-01T10:00:00Z'), 330).toISOString(), '2025-12-31T18:30:00.000Z'));
t('day start: UTC offset 0', () => assert.strictEqual(localDayStart(new Date('2026-03-05T13:00:00Z'), 0).toISOString(), '2026-03-05T00:00:00.000Z'));
t('ids: prefixed and bare ids parse', () => { assert.strictEqual(parse('vehicle', 'V12'), 12); assert.strictEqual(parse('vehicle', '12'), 12); assert.strictEqual(fmt('session', 7), 'S7'); });
t('ids: wrong prefix / junk rejected', () => { assert.throws(() => parse('vehicle', 'U12')); assert.throws(() => parse('user', "1; DROP TABLE users")); });
t('space code parsing', () => { assert.deepStrictEqual(parseSpaceCode('b5'), { zone: 'B', number: 5 }); assert.throws(() => parseSpaceCode('AB5')); });
t('validate: password rules', () => { assert.throws(() => V.password('short1')); assert.throws(() => V.password('allletters')); assert.strictEqual(V.password('Abcdef12'), 'Abcdef12'); });
t('validate: email normalised/rejected', () => { assert.strictEqual(V.email(' A@B.com '), 'a@b.com'); assert.throws(() => V.email('nope')); });
t('validate: plate + normalisation', () => { assert.strictEqual(V.plate('ka-05-mx-4821'), 'KA-05-MX-4821'); assert.strictEqual(V.plateNorm('KA-05 MX-4821'), 'KA05MX4821'); assert.throws(() => V.plate("x'; --")); });
t('validate: photo must be an image data-URL', () => { assert.strictEqual(V.photo(null), null); assert.throws(() => V.photo('http://evil/x.jpg')); assert.ok(V.photo('data:image/jpeg;base64,AAAA')); });
t('serialize: vehicle shape matches the UI', () => {
  const v = S.vehicle({ id: 3, owner_id: 4, plate: 'X', kind: 'bike', vehicle_type: 'Two-Wheeler', color: '#fff', photo: null, is_active: 1 });
  assert.deepStrictEqual(v, { id: 'V3', plate: 'X', type: 'Two-Wheeler', ownerId: 'U4', kind: 'bike', color: '#fff', removed: false });
});
t('serialize: reservation vs session tickets', () => {
  const r = S.reservationTx({ id: 5, vehicle_id: 1, reserved_at: t0, status: 'active', zone_code: 'C', space_number: 3 });
  assert.strictEqual(r.id, 'R5'); assert.strictEqual(r.status, 'reserved'); assert.strictEqual(r.spaceId, 'C3');
  const s = S.sessionTx({ id: 9, vehicle_id: 1, entry_time: t0, exit_time: null, fee: 0, status: 'active', zone_code: 'B', space_number: 5, reservation_id: 5 });
  assert.strictEqual(s.id, 'S9'); assert.strictEqual(s.viaReservation, true);
});
/* ---- demo payments ---- */
const P = require('../utils/payment');
t('payment: only the four demo methods are accepted', () => {
  ['upi', 'phonepe', 'gpay', 'card'].forEach(m => assert.strictEqual(P.method(m), m));
  ['cash', 'paypal', '', null, undefined, '__proto__', 'toString', ['upi']].forEach(m => assert.throws(() => P.method(m)));
});
t('payment: PhonePe/Google Pay are recorded as UPI in the payments table', () => assert.deepStrictEqual(['upi', 'phonepe', 'gpay', 'card'].map(P.ledgerMethod), ['upi', 'upi', 'upi', 'card']));
t('payment: transaction ids are unique, dated in campus time and accepted back', () => {
  const ids = new Set(Array.from({ length: 2000 }, () => P.newTransactionId(new Date('2026-01-01T20:00:00Z'), 330)));
  assert.strictEqual(ids.size, 2000);
  const id = [...ids][0]; assert.ok(/^DEMO-20260102-[0-9A-F]{12}$/.test(id), id); assert.strictEqual(P.transactionId(id.toLowerCase()), id);
  assert.strictEqual(P.counterId(7), 'CTR-000007'); assert.throws(() => P.transactionId("DEMO-1' OR '1'='1"));
});
t('payment: invalid amounts never match', () => {
  assert.ok(P.sameAmount(20, 20)); assert.ok(P.sameAmount(20.5, '20.50'));
  [0, -20, 1, 19.99, 20.01, 2000, '20', null, NaN, Infinity, {}, [20]].forEach(v => assert.ok(!P.sameAmount(v, 20), String(v)));
});
t('payment: date filter covers the whole campus day; bad dates rejected', () => {
  assert.strictEqual(P.localDate('2026-01-02', 0, 330).toISOString(), '2026-01-01T18:30:00.000Z');
  assert.strictEqual(P.localDate('2026-01-02', 1, 330).toISOString(), '2026-01-02T18:30:00.000Z');
  ['2026-02-30', '02-01-2026', 'abc', ['2026-01-02', '2026-01-03'] + '', '0000-01-01'].forEach(v => assert.throws(() => P.localDate(v)));
});
console.log(`\n${n} tests passed`);
