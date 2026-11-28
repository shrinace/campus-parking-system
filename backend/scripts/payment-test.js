// End-to-end tests for the DEMO payment system. Needs: database migrated and the server running (npm start).
//   npm run test:payments        (uses http://localhost:3000, or BASE_URL=...)
// WARNING: writes test users, vehicles, sessions and payments into the connected database — use a test copy
// (see DEMO_PAYMENTS.md). Admin login: admin@campus.edu / Admin@123, or set ADMIN_EMAIL / ADMIN_PASSWORD.
const assert = require('assert');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@campus.edu', password: process.env.ADMIN_PASSWORD || 'Admin@123' };
let passed = 0, failed = 0;

class Client {
  constructor() { this.cookie = ''; }
  async call(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    sc.forEach(c => { const kv = c.split(';')[0]; this.cookie = kv.endsWith('=') ? '' : kv; });
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) {}
    return { status: res.status, data, text };
  }
  get(u) { return this.call('GET', u); } post(u, b = {}) { return this.call('POST', u, b); } del(u) { return this.call('DELETE', u); }
}
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); } catch (e) { failed++; console.log('  ✘', name, '\n      ', e.message); }
}
const is = (r, status) => assert.strictEqual(r.status, status, `expected ${status}, got ${r.status}: ${r.text}`);
const tag = Math.random().toString(36).slice(2, 8).toUpperCase();

(async () => {
  const admin = new Client(), u1 = new Client(), u2 = new Client(), anon = new Client();
  const emails = [`pay1.${tag}@test.com`.toLowerCase(), `pay2.${tag}@test.com`.toLowerCase()];
  const users = [], cars = [];
  const park = async i => { const r = await admin.post('/api/sessions/entry', { vehicleId: cars[i] }); is(r, 201); return r.data.session; };
  const mine = async c => { const r = await c.get('/api/payments/my'); is(r, 200); return r.data; };
  const start = async (c, sessionId, method = 'upi') => { const r = await c.post('/api/payments/initiate', { sessionId, method }); is(r, 201); return r.data.payment; };
  const confirm = (c, p, body) => c.post(`/api/payments/${p.transactionId}/confirm`, body === undefined ? { amount: p.amount } : body);
  const all = async (qs = '') => { const r = await admin.get('/api/payments' + qs); is(r, 200); return r.data; };
  const bay = async id => (await admin.get('/api/spaces')).data.spaces.find(s => s.id === id).status;

  await t('setup: admin signs in, two users each with a car', async () => {
    is(await admin.post('/api/auth/login', { ...ADMIN, as: 'admin' }), 200);
    for (const [i, c] of [u1, u2].entries()) {
      const r = await c.post('/api/auth/register', { name: `Payer ${i + 1} ${tag}`, email: emails[i], password: 'Passw0rd!x', category: 'Student' });
      is(r, 201); users.push(r.data.user.id);
      const v = await c.post('/api/vehicles', { plate: `PY-0${i + 1}-${tag}`, kind: 'hatch', color: '#e63946' }); is(v, 201); cars.push(v.data.vehicle.id);
    }
  });
  if (users.length !== 2) { console.log('\nSetup failed — stopping.'); process.exit(1); }

  let s1, p1;
  await t('access: payment APIs need a login (401) and the CSRF header (403)', async () => {
    is(await anon.get('/api/payments'), 401); is(await anon.get('/api/payments/my'), 401);
    is(await anon.post('/api/payments/initiate', { sessionId: 'S1', method: 'upi' }), 401);
    const r = await fetch(BASE + '/api/payments/initiate', { method: 'POST', headers: { Cookie: u1.cookie } }); assert.strictEqual(r.status, 403);
  });
  await t('user sees the current fee for the parked session as Pending', async () => {
    s1 = await park(0);
    const d = await mine(u1); assert.strictEqual(d.dues.length, 1);
    assert.deepStrictEqual([d.dues[0].sessionId, d.dues[0].amount, d.dues[0].status, d.dues[0].parked], [s1.id, 20, 'pending', true]);
    assert.strictEqual((await mine(u2)).dues.length, 0);
  });
  await t('invalid input: bad method / session id rejected (400), unknown session (404)', async () => {
    for (const method of ['cash', 'bitcoin', '', null]) is(await u1.post('/api/payments/initiate', { sessionId: s1.id, method }), 400);
    is(await u1.post('/api/payments/initiate', { sessionId: 'abc', method: 'upi' }), 400);
    is(await u1.post('/api/payments/initiate', { sessionId: 'S999999999', method: 'upi' }), 404);
    is(await u1.post('/api/payments/NOPE/confirm', {}), 400);
  });
  await t('amount sent by the browser is ignored when starting a payment', async () => {
    const r = await u1.post('/api/payments/initiate', { sessionId: s1.id, method: 'upi', amount: 1 }); is(r, 201);
    p1 = r.data.payment; assert.strictEqual(p1.amount, 20); assert.strictEqual(p1.status, 'pending');
    assert.ok(/^DEMO-\d{8}-[0-9A-F]{12}$/.test(p1.transactionId)); assert.ok(/NO REAL MONEY/.test(r.data.notice));
  });
  await t('re-opening the payment (other method) keeps one pending transaction', async () => {
    const again = await start(u1, s1.id, 'gpay'); assert.strictEqual(again.transactionId, p1.transactionId); assert.strictEqual(again.methodLabel, 'Google Pay');
    assert.strictEqual((await mine(u1)).history.filter(h => h.sessionId === s1.id).length, 1);
  });
  await t('access: another user cannot start, confirm or view this payment (403)', async () => {
    is(await u2.post('/api/payments/initiate', { sessionId: s1.id, method: 'upi' }), 403);
    is(await confirm(u2, p1), 403); is(await u2.get(`/api/payments/${p1.transactionId}/receipt`), 403);
    assert.ok(!(await mine(u2)).history.some(h => h.transactionId === p1.transactionId));
  });
  await t('access: user cannot list all payments or collect cash; admin cannot pay for a user', async () => {
    is(await u1.get('/api/payments'), 403); is(await u1.get('/api/payments?userId=' + users[1]), 403);
    is(await u1.post('/api/payments/collect', { sessionId: s1.id }), 403);
    is(await admin.post('/api/payments/initiate', { sessionId: s1.id, method: 'upi' }), 403); is(await confirm(admin, p1), 403);
  });
  await t('no receipt before the payment succeeds (409)', async () => is(await u1.get(`/api/payments/${p1.transactionId}/receipt`), 409));
  await t('invalid amount on confirm → 400, transaction Failed, nothing paid', async () => {
    is(await confirm(u1, p1, { amount: 1 }), 400);
    const d = await mine(u1); assert.strictEqual(d.dues[0].status, 'failed');
    assert.strictEqual(d.history.find(h => h.transactionId === p1.transactionId).status, 'failed');
    assert.strictEqual(d.totals.successfulCount, 0); assert.strictEqual(await bay(s1.spaceId), 'occupied');
    is(await confirm(u1, p1), 409);                                   // a failed transaction cannot be revived
  });
  await t('other bad amounts (0, negative, text, huge, null) are all rejected', async () => {
    for (const amount of [0, -20, '20', 999999, null, 20.01]) is(await confirm(u1, await start(u1, s1.id), { amount }), 400);
    assert.strictEqual((await mine(u1)).totals.successfulCount, 0);
  });
  await t('simulated failure → Failed, vehicle stays parked', async () => {
    const p = await start(u1, s1.id, 'card'); const r = await confirm(u1, p, { amount: p.amount, simulateFailure: true });
    is(r, 200); assert.strictEqual(r.data.payment.status, 'failed'); assert.strictEqual(await bay(s1.spaceId), 'occupied');
    is(await confirm(u1, await start(u1, s1.id), { simulateFailure: 'yes' }), 400);
  });
  let paid;
  await t('DUPLICATES: 5 simultaneous confirmations → exactly one succeeds', async () => {
    const p = await start(u1, s1.id, 'phonepe');
    const rs = await Promise.all(Array.from({ length: 5 }, () => confirm(u1, p)));
    assert.deepStrictEqual(rs.map(r => r.status).sort(), [200, 409, 409, 409, 409], rs.map(r => r.text).join('\n'));
    paid = rs.find(r => r.status === 200).data.payment;
    assert.deepStrictEqual([paid.status, paid.amount, paid.methodLabel], ['successful', 20, 'PhonePe']);
  });
  await t('success closes the session, frees the bay and records one payment', async () => {
    assert.strictEqual(await bay(s1.spaceId), 'available');
    const d = await mine(u1); assert.strictEqual(d.dues.length, 0);
    assert.strictEqual(d.history.filter(h => h.sessionId === s1.id && h.status === 'successful').length, 1);
    assert.strictEqual(d.totals.revenue, 20);
    const tx = (await u1.get('/api/sessions')).data.sessions.filter(s => s.id === s1.id);
    assert.strictEqual(tx.length, 1, 'session listed twice'); assert.deepStrictEqual([tx[0].status, tx[0].fee, tx[0].paymentMethod], ['completed', 20, 'upi']);
  });
  await t('DUPLICATES: paying or checking out the same session again → 409', async () => {
    is(await u1.post('/api/payments/initiate', { sessionId: s1.id, method: 'upi' }), 409);
    is(await confirm(u1, paid), 409); is(await admin.post(`/api/sessions/${s1.id}/checkout`, {}), 409);
    is(await admin.post('/api/payments/collect', { sessionId: s1.id }), 409);
  });
  await t('receipt: owner and admin get it, others do not', async () => {
    for (const c of [u1, admin]) {
      const r = await c.get(`/api/payments/${paid.transactionId}/receipt`); is(r, 200);
      const x = r.data.receipt; assert.ok(/^RCPT-\d{6}$/.test(x.receiptNo)); assert.strictEqual(x.user.email, emails[0]); assert.strictEqual(x.amount, 20);
      assert.strictEqual(x.plate, `PY-01-${tag}`); assert.ok(x.entry && x.exit); assert.ok(/NO REAL MONEY/.test(r.data.notice));
    }
    is(await u2.get(`/api/payments/${paid.transactionId}/receipt`), 403); is(await anon.get(`/api/payments/${paid.transactionId}/receipt`), 401);
    is(await admin.get('/api/payments/DEMO-20000101-000000000000/receipt'), 404);
  });

  let s2;
  await t('"Exit · User Pays Online": exit recorded, bay freed, payment Pending', async () => {
    s2 = await park(1);
    const r = await admin.post(`/api/sessions/${s2.id}/checkout`, { paymentMethod: 'later' }); is(r, 200);
    assert.deepStrictEqual([r.data.session.status, r.data.session.fee, r.data.session.paymentMethod], ['completed', 20, null]);
    assert.strictEqual(await bay(s2.spaceId), 'available');
    const d = await mine(u2); assert.deepStrictEqual([d.dues.length, d.dues[0].parked, d.dues[0].status], [1, false, 'pending']);
    const a = await all(`?userId=${users[1]}&status=pending`); assert.strictEqual(a.transactions.length, 1); assert.strictEqual(a.transactions[0].transactionId, null);
  });
  await t('user with unpaid fees cannot be removed', async () => is(await admin.del('/api/users/' + users[1]), 409));
  await t('exited session can be paid from the user account', async () => {
    const p = await start(u2, s2.id, 'card'); const r = await confirm(u2, p); is(r, 200);
    assert.deepStrictEqual([r.data.payment.status, r.data.payment.methodLabel], ['successful', 'Credit/Debit Card']);
    assert.strictEqual((await mine(u2)).dues.length, 0);
  });
  await t('counter checkout still works and closes an open online attempt', async () => {
    const s = await park(1), p = await start(u2, s.id);
    const r = await admin.post(`/api/sessions/${s.id}/checkout`, {}); is(r, 200); assert.strictEqual(r.data.session.paymentMethod, 'cash');
    is(await confirm(u2, p), 409);
    const rows = (await all('?userId=' + users[1])).transactions.filter(x => x.sessionId === s.id);
    assert.deepStrictEqual(rows.map(x => x.status).sort(), ['failed', 'successful']);
    const cash = rows.find(x => x.status === 'successful'); assert.ok(/^CTR-\d{6}$/.test(cash.transactionId));
    is(await u2.get(`/api/payments/${cash.transactionId}/receipt`), 200); is(await u1.get(`/api/payments/${cash.transactionId}/receipt`), 403);
  });
  await t('DUPLICATES: online confirm racing counter checkout → paid exactly once', async () => {
    for (let i = 0; i < 3; i++) {
      const s = await park(1), p = await start(u2, s.id);
      const [a, b] = await Promise.all([confirm(u2, p), admin.post(`/api/sessions/${s.id}/checkout`, {})]);
      assert.deepStrictEqual([a.status, b.status].sort(), [200, 409], a.text + b.text);
      assert.strictEqual((await all('?userId=' + users[1] + '&status=successful')).transactions.filter(x => x.sessionId === s.id).length, 1);
    }
  });
  await t('admin can collect cash for an unpaid exit (once)', async () => {
    const s = await park(1);
    is(await admin.post('/api/payments/collect', { sessionId: s.id }), 409);          // still parked
    is(await admin.post(`/api/sessions/${s.id}/checkout`, { paymentMethod: 'later' }), 200);
    const rs = await Promise.all([1, 2].map(() => admin.post('/api/payments/collect', { sessionId: s.id })));
    assert.deepStrictEqual(rs.map(r => r.status).sort(), [201, 409]);
    assert.strictEqual((await mine(u2)).dues.length, 0);
  });
  await t('admin: history shows name, email, vehicle, id, method, amount, time, status', async () => {
    const row = (await all()).transactions.find(x => x.transactionId === paid.transactionId);
    assert.deepStrictEqual([row.user.name, row.user.email, row.plate, row.methodLabel, row.amount, row.status], [`Payer 1 ${tag}`, emails[0], `PY-01-${tag}`, 'PhonePe', 20, 'successful']);
    assert.ok(row.time > 0);
  });
  await t('admin: filters by user, status and date; totals match the rows', async () => {
    const byUser = await all('?userId=' + users[0]); assert.ok(byUser.transactions.length && byUser.transactions.every(x => x.user.id === users[0]));
    const ok = await all(`?userId=${users[0]}&status=successful`); assert.deepStrictEqual([ok.totals.successfulCount, ok.totals.revenue], [1, 20]);
    const bad = await all(`?userId=${users[0]}&status=failed`); assert.ok(bad.transactions.every(x => x.status === 'failed')); assert.strictEqual(bad.totals.revenue, 0);
    const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);       // campus date (IST)
    assert.ok((await all(`?from=${day}&to=${day}&userId=${users[0]}`)).transactions.length >= 1);
    assert.strictEqual((await all('?from=2001-01-01&to=2001-01-02')).transactions.length, 0);
    const o = (await all()).overall; assert.ok(o.successfulCount >= 6); assert.strictEqual(o.revenue, o.onlineRevenue + o.counterRevenue);
  });
  await t('admin: bad filters → 400', async () => {
    for (const q of ['?from=yesterday', '?to=2026-13-01', '?from=2026-02-02&to=2026-02-01', '?status=paid', "?userId=1%20OR%201=1"]) is(await admin.get('/api/payments' + q), 400);
  });
  await t('existing reports count each payment once', async () => {
    const r = await admin.get('/api/reports/summary'), o = (await all()).overall; is(r, 200);
    assert.strictEqual(r.data.totalRevenue, o.revenue); assert.strictEqual(r.data.completedSessions, o.successfulCount);
    const csv = (await admin.get('/api/reports/export.csv')).text.split('\r\n').filter(l => l.startsWith(s1.id + ','));
    assert.strictEqual(csv.length, 1);
  });

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('Could not run tests:', e.message, '\nIs the server running on ' + BASE + '?'); process.exit(2); });
