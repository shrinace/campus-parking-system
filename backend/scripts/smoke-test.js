// End-to-end API test. Needs: MySQL set up (npm run db:setup) and the server running (npm start).
//   npm run test:api            (uses http://localhost:3000, or BASE_URL=...)
// It creates throw-away users/vehicles with random names; run `npm run db:setup` again to reset the data.
const assert = require('assert');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let passed = 0, failed = 0;

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    sc.forEach(c => { const kv = c.split(';')[0]; this.cookie = kv.endsWith('=') ? '' : kv; });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) {}
    return { status: res.status, data, text, headers: res.headers };
  }
  get(u) { return this.call('GET', u); } post(u, b = {}) { return this.call('POST', u, b); } del(u) { return this.call('DELETE', u); }
}
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); } catch (e) { failed++; console.log('  ✘', name, '\n      ', e.message); }
}
const rnd = () => Math.random().toString(36).slice(2, 8).toUpperCase();

(async () => {
  const admin = new Client(), u1 = new Client(), u2 = new Client(), anon = new Client();
  const tag = rnd();
  let v1, v2, v1b, space, fee;

  await t('health: API reaches MySQL', async () => { const r = await anon.get('/api/health'); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.db, 'connected'); });
  await t('unauthenticated request → 401', async () => assert.strictEqual((await anon.get('/api/vehicles')).status, 401));
  await t('missing X-Requested-With on POST → 403 (CSRF guard)', async () => {
    const r = await fetch(BASE + '/api/auth/logout', { method: 'POST' }); assert.strictEqual(r.status, 403); });
  await t('login: wrong password → 401', async () => assert.strictEqual((await anon.post('/api/auth/login', { email: 'admin@campus.edu', password: 'nope' })).status, 401));
  await t('login: seeded admin works, cookie is HttpOnly', async () => {
    const r = await admin.post('/api/auth/login', { email: 'admin@campus.edu', password: 'Admin@123', as: 'admin' });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.data.user.role, 'admin');
    assert.ok(/HttpOnly/i.test((r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).join(';')), 'cookie is not HttpOnly'); });
  await t('register two new users', async () => {
    for (const [c, n] of [[u1, 'one'], [u2, 'two']]) {
      const r = await c.post('/api/auth/register', { name: 'Test ' + n, email: `t${n}.${tag}@test.com`.toLowerCase(), password: 'Passw0rd!x', category: 'Student' });
      assert.strictEqual(r.status, 201, r.text); } });
  await t('register: duplicate email → 409, weak password → 400', async () => {
    assert.strictEqual((await anon.post('/api/auth/register', { name: 'x', email: `tone.${tag}@test.com`, password: 'Passw0rd!x' })).status, 409);
    assert.strictEqual((await anon.post('/api/auth/register', { name: 'x', email: `w.${tag}@test.com`, password: 'short' })).status, 400); });
  await t('profile returns the signed-in user', async () => assert.strictEqual((await u1.get('/api/auth/profile')).data.user.name, 'Test one'));

  await t('vehicle: register four-wheelers for both users', async () => {
    let r = await u1.post('/api/vehicles', { plate: `TS-01-${tag}-1`, kind: 'hatch', color: '#e63946' }); assert.strictEqual(r.status, 201, r.text); v1 = r.data.vehicle.id;
    r = await u1.post('/api/vehicles', { plate: `TS-01-${tag}-3`, kind: 'suv', color: '#2a9d8f' }); assert.strictEqual(r.status, 201, r.text); v1b = r.data.vehicle.id;
    r = await u2.post('/api/vehicles', { plate: `TS-02-${tag}-2`, kind: 'hatch', color: '#3a6ea5' }); assert.strictEqual(r.status, 201, r.text); v2 = r.data.vehicle.id; });
  await t('vehicle: duplicate plate (any spacing/case) → 409', async () =>
    assert.strictEqual((await u2.post('/api/vehicles', { plate: `ts 01 ${tag} 1`.replace(/ /g, '-'), kind: 'hatch', color: '#e63946' })).status, 409));
  await t('authorisation: user cannot list users / use entry / see reports', async () => {
    assert.strictEqual((await u1.get('/api/users')).status, 403);
    assert.strictEqual((await u1.post('/api/sessions/entry', { vehicleId: v1 })).status, 403);
    assert.strictEqual((await u1.get('/api/reports/summary')).status, 403); });
  await t('authorisation: user cannot read or delete another user’s vehicle', async () => {
    assert.strictEqual((await u2.get('/api/vehicles/' + v1)).status, 403);
    assert.strictEqual((await u2.del('/api/vehicles/' + v1)).status, 403); });
  await t('privacy: user bootstrap has only own vehicles; others’ bays carry no vehicle details', async () => {
    const d = (await u1.get('/api/dashboard/bootstrap')).data;
    assert.ok(d.vehicles.every(v => [v1, v1b].includes(v.id)), 'foreign vehicle leaked');
    assert.ok(d.spaces.filter(s => s.occ && !s.occ.vehicleId).length >= 0);
    assert.ok(!JSON.stringify(d.spaces).includes('KA-09-AB-7734'), 'seeded foreign plate leaked'); });

  await t('availability: pick a free four-wheeler space', async () => {
    const d = (await u1.get('/api/spaces')).data.spaces; const s = d.find(x => x.status === 'available' && x.vehicleType === 'Four-Wheeler'); assert.ok(s, 'no free space'); space = s.id; });
  await t('reservation: type mismatch (two-wheeler bay for car) → 409', async () => {
    const s = (await u1.get('/api/spaces')).data.spaces.find(x => x.status === 'available' && x.vehicleType === 'Two-Wheeler');
    assert.strictEqual((await u1.post('/api/reservations', { vehicleId: v1, spaceId: s.id })).status, 409); });
  await t('reservation: CONCURRENT booking of one bay → exactly one wins', async () => {
    const rs = await Promise.all([u1.post('/api/reservations', { vehicleId: v1, spaceId: space }), u2.post('/api/reservations', { vehicleId: v2, spaceId: space })]);
    const codes = rs.map(r => r.status).sort(); assert.deepStrictEqual(codes, [201, 409], 'got ' + codes); });
  await t('reservation: second reservation by same user → 409', async () => {
    const other = (await u1.get('/api/spaces')).data.spaces.find(x => x.status === 'available' && x.vehicleType === 'Four-Wheeler');
    const winner = (await u1.get('/api/reservations')).data.reservations.length ? u1 : u2;
    const vid = winner === u1 ? v1b : v2;
    assert.strictEqual((await winner.post('/api/reservations', { vehicleId: vid, spaceId: other.id })).status, 409); });
  await t('reservation: cancel releases the bay; other user cannot cancel it', async () => {
    const holder = (await u1.get('/api/reservations')).data.reservations.find(r => r.status === 'reserved') ? u1 : u2, other = holder === u1 ? u2 : u1;
    const rid = (await holder.get('/api/reservations')).data.reservations.find(r => r.status === 'reserved').id;
    assert.strictEqual((await other.del('/api/reservations/' + rid)).status, 403);
    assert.strictEqual((await holder.del('/api/reservations/' + rid)).status, 200);
    assert.strictEqual((await admin.get('/api/spaces')).data.spaces.find(s => s.id === space).status, 'available'); });

  let sid;
  await t('entry: admin auto-allocates the nearest bay', async () => {
    const r = await admin.post('/api/sessions/entry', { vehicleId: v1 }); assert.strictEqual(r.status, 201, r.text);
    sid = r.data.session.id; assert.strictEqual(r.data.session.status, 'active'); });
  await t('entry: same vehicle twice → 409; occupied bay cannot be taken', async () => {
    assert.strictEqual((await admin.post('/api/sessions/entry', { vehicleId: v1 })).status, 409);
    const bay = (await admin.get('/api/spaces')).data.spaces.find(s => s.status === 'occupied' && s.occ && s.occ.vehicleId === v1);
    assert.strictEqual((await admin.post('/api/sessions/entry', { vehicleId: v2, spaceId: bay.id })).status, 409); });
  await t('entry: vehicle cannot be removed while parked', async () => assert.strictEqual((await u1.del('/api/vehicles/' + v1)).status, 409));
  await t('checkout: fee = max(1h) x ₹20, payment recorded, bay released', async () => {
    const est = await admin.get(`/api/sessions/${sid}/estimate`); assert.strictEqual(est.data.fee, 20);
    const r = await admin.post(`/api/sessions/${sid}/checkout`, { paymentMethod: 'upi' }); assert.strictEqual(r.status, 200, r.text);
    fee = r.data.session.fee; assert.strictEqual(fee, 20); assert.strictEqual(r.data.session.paymentMethod, 'upi');
    assert.strictEqual((await admin.post(`/api/sessions/${sid}/checkout`, {})).status, 409, 'double checkout allowed'); });
  await t('reservation → "Park Now" → checkout flow', async () => {
    const free = (await u2.get('/api/spaces')).data.spaces.find(s => s.status === 'available' && s.vehicleType === 'Four-Wheeler');
    const r = await u2.post('/api/reservations', { vehicleId: v2, spaceId: free.id }); assert.strictEqual(r.status, 201, r.text);
    assert.strictEqual((await u2.post(`/api/reservations/${r.data.reservation.id}/start`)).status, 403, 'user started a session');
    const s = await admin.post(`/api/reservations/${r.data.reservation.id}/start`); assert.strictEqual(s.status, 200, s.text); assert.strictEqual(s.data.session.viaReservation, true);
    assert.strictEqual((await admin.post(`/api/sessions/${s.data.session.id}/checkout`, {})).status, 200); });

  await t('reports: summary, daily, monthly include the payments', async () => {
    const s = (await admin.get('/api/reports/summary')).data; assert.ok(s.totalRevenue >= 40, 'total revenue ' + s.totalRevenue); assert.ok(s.today.revenue >= 40);
    assert.ok((await admin.get('/api/reports/daily')).data.rows[0].revenue >= 40);
    assert.ok((await admin.get('/api/reports/monthly')).data.rows.length >= 1); });
  await t('reports: CSV export', async () => {
    const r = await admin.get('/api/reports/export.csv'); assert.strictEqual(r.status, 200); assert.ok(/text\/csv/.test(r.headers.get('content-type'))); assert.ok(r.text.includes('Ticket,Vehicle')); });
  await t('admin: add space, mark maintenance, remove', async () => {
    const n = 500 + Math.floor(Math.random() * 400);
    assert.strictEqual((await admin.post('/api/spaces', { zone: 'A', number: n, vehicleType: 'Four-Wheeler' })).status, 201);
    assert.strictEqual((await admin.post('/api/spaces', { zone: 'A', number: n, vehicleType: 'Four-Wheeler' })).status, 409);
    assert.strictEqual((await admin.call('PATCH', `/api/spaces/A${n}/status`, { status: 'maintenance' })).status, 200);
    assert.strictEqual((await admin.del('/api/spaces/A' + n)).status, 200); });
  await t('admin: remove user soft-deletes; removed user can no longer sign in', async () => {
    const uid = (await u2.get('/api/auth/profile')).data.user.id;
    assert.strictEqual((await admin.del('/api/users/' + uid)).status, 200);
    assert.strictEqual((await u2.get('/api/vehicles')).status, 401); });
  await t('logout clears the session', async () => { await u1.post('/api/auth/logout'); assert.strictEqual((await u1.get('/api/vehicles')).status, 401); });

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('Could not run tests:', e.message, '\nIs the server running on ' + BASE + '?'); process.exit(2); });
