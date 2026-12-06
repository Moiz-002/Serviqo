// Module 6: Safepay hosted checkout and worker withdrawals.
// Unit tests for the Safepay helpers, then the whole flow through the real
// Express app (in-memory MongoDB) against a local fake Safepay API that
// answers like the sandbox, so the exact requests Safepay receives are checked.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

const safepay = require('../services/safepay');

const KEYS = { SAFEPAY_API_KEY: 'sec_test_public', SAFEPAY_SECRET_KEY: 'test-secret-key', SAFEPAY_WEBHOOK_SECRET: 'whsec_test' };

test('config defaults to the Safepay sandbox and is off without keys', () => {
  const none = safepay.getConfig({});
  assert.equal(none.environment, 'sandbox');
  assert.equal(none.apiBase, 'https://sandbox.api.getsafepay.com');
  assert.equal(safepay.isConfigured(none), false);
  assert.deepEqual(safepay.publicStatus(none), { gateway: 'safepay', enabled: false, environment: 'sandbox' });
  const live = safepay.getConfig({ ...KEYS, SAFEPAY_ENV: 'production' });
  assert.equal(live.apiBase, 'https://api.getsafepay.com');
  assert.equal(live.checkoutBase, 'https://getsafepay.com');
  assert.equal(JSON.stringify(safepay.publicStatus(live)).includes('secret'), false, 'never exposes keys');
});

test('amounts are sent in paisa', () => {
  assert.equal(safepay.toMinor(3500), 350000);
  assert.equal(safepay.toMinor(99.5), 9950);
  assert.throws(() => safepay.toMinor(0));
});

test('checkout URL points at the hosted /embedded/ page with tracker and tbt', () => {
  const url = new URL(safepay.checkoutUrl({
    tracker: 'track_1', tbt: 'tbt_1', orderId: 'SP-1', redirectUrl: 'https://api/r', cancelUrl: 'https://api/c',
  }, safepay.getConfig(KEYS)));
  assert.equal(url.origin + url.pathname, 'https://sandbox.api.getsafepay.com/embedded/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    environment: 'sandbox', tracker: 'track_1', tbt: 'tbt_1', source: 'hosted',
    redirect_url: 'https://api/r', cancel_url: 'https://api/c', order_id: 'SP-1',
  });
});

test('webhook signatures are HMAC-SHA512 of the raw body', () => {
  const config = safepay.getConfig(KEYS);
  const body = Buffer.from('{"type":"payment.succeeded","data":{"tracker":"track_1"}}');
  const sig = crypto.createHmac('sha512', 'whsec_test').update(body).digest('hex');
  assert.equal(safepay.verifyWebhook(body, sig, config), true);
  assert.equal(safepay.verifyWebhook(body, sig.toUpperCase(), config), true);
  assert.equal(safepay.verifyWebhook(Buffer.from(`${body} `), sig, config), false, 'any change breaks it');
  assert.equal(safepay.verifyWebhook(body, 'abc', config), false);
  assert.equal(safepay.verifyWebhook(body, sig, safepay.getConfig({})), false, 'no secret trusts nothing');
});

test('tracker lookups read the real sandbox shape and the nested SDK shape', async () => {
  const config = safepay.getConfig(KEYS);
  const reply = (body) => async () => ({ ok: true, status: 200, json: async () => body });
  const flat = await safepay.fetchTracker('track_a', { config, fetchImpl: reply({ ok: true, data: {
    token: 'track_a', state: 'TRACKER_ENDED', payment_method_kind: 'card',
    purchase_totals: { quote_amount: { currency: 'PKR', amount: 200000 } },
  } }) });
  assert.deepEqual(flat, { tracker: 'track_a', state: 'TRACKER_ENDED', paid: true, amount: 2000, currency: 'PKR', paymentName: 'Card' });
  const nested = await safepay.fetchTracker('track_b', { config, fetchImpl: reply({ data: {
    tracker: { token: 'track_b', state: 'TRACKER_STARTED', purchase_totals: { quote_amount: { currency: 'PKR', amount: 5000 } } },
    action: { payment_method: { card_type: 'VISA', last_four: '1096' } },
  } }) });
  assert.equal(nested.paid, false);
  assert.equal(nested.amount, 50);
  assert.equal(nested.paymentName, 'VISA •••• 1096');
});

test('API calls send the merchant secret header and surface failures safely', async () => {
  safepay._resetPassportCache();
  const config = safepay.getConfig(KEYS);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/order/payments/v3/')) return { ok: true, status: 201, json: async () => ({ data: { tracker: { token: 'track_abc', state: 'TRACKER_STARTED' } } }) };
    if (url.endsWith('/client/passport/v1/token')) return { ok: true, status: 200, json: async () => ({ data: 'tbt_xyz' }) };
    return { ok: false, status: 401, json: async () => ({ status: { errors: ['unauthorized'] } }) };
  };
  assert.equal(await safepay.createTracker({ amount: 3500, orderId: 'SP-1' }, { config, fetchImpl }), 'track_abc');
  assert.equal(calls[0].init.headers['X-SFPY-MERCHANT-SECRET'], 'test-secret-key');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    merchant_api_key: 'sec_test_public', intent: 'CYBERSOURCE', mode: 'payment', currency: 'PKR', amount: 350000, metadata: { order_id: 'SP-1' },
  });
  assert.equal(await safepay.passportToken({ config, fetchImpl }), 'tbt_xyz');
  assert.equal(await safepay.passportToken({ config, fetchImpl }), 'tbt_xyz');
  assert.equal(calls.filter((c) => c.url.endsWith('/token')).length, 1, 'passport token is cached');

  const original = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(safepay.fetchTracker('track_x', { config, fetchImpl }),
      (error) => error instanceof safepay.SafepayError && !error.message.includes('secret'));
  } finally {
    console.warn = original;
  }
  await assert.rejects(safepay.createTracker({ amount: 1, orderId: 'x' }, { config: safepay.getConfig({}) }), (e) => e.status === 503);
});

// ─── Full flow through the API ─────────────────────────────────────────────

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

test('end to end: checkout, redirect, cancel, webhook, status check, withdrawals', async (t) => {
  let MongoMemoryServer;
  try {
    ({ MongoMemoryServer } = require('mongodb-memory-server'));
  } catch {
    t.skip('mongodb-memory-server not installed');
    return;
  }

  // Fake Safepay API: trackers start open; the test "pays" them.
  const trackers = new Map();
  const requests = [];
  let seq = 0;
  const fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, secret: req.headers['x-sfpy-merchant-secret'], body: raw ? JSON.parse(raw) : null });
      res.setHeader('Content-Type', 'application/json');
      if (req.headers['x-sfpy-merchant-secret'] !== KEYS.SAFEPAY_SECRET_KEY) {
        res.statusCode = 401;
        res.end('{"status":{"errors":["invalid secret"]}}');
        return;
      }
      if (req.method === 'POST' && req.url === '/order/payments/v3/') {
        seq += 1;
        const token = `track_${seq}`;
        const body = JSON.parse(raw);
        trackers.set(token, { state: 'TRACKER_STARTED', amount: body.amount });
        res.statusCode = 201;
        res.end(JSON.stringify({ data: { tracker: { token, state: 'TRACKER_STARTED' } } }));
        return;
      }
      if (req.method === 'POST' && req.url === '/client/passport/v1/token') {
        res.end(JSON.stringify({ data: 'tbt_sandbox' }));
        return;
      }
      const m = /^\/reporter\/api\/v1\/payments\/([^/]+)$/.exec(req.url);
      if (req.method === 'GET' && m && trackers.has(decodeURIComponent(m[1]))) {
        const tr = trackers.get(decodeURIComponent(m[1]));
        const amount = { currency: 'PKR', amount: tr.paidAmount ?? tr.amount };
        // Same shape as the real sandbox reporter API: fields directly under data.
        res.end(JSON.stringify({ ok: true, data: {
          token: m[1], state: tr.state, intent: 'CYBERSOURCE', mode: 'payment',
          payment_method_kind: 'card',
          purchase_totals: { quote_amount: amount, base_amount: amount },
          charge: tr.state === 'TRACKER_ENDED' ? { tracker: m[1], amount, net: amount } : null,
          events: [],
        } }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  const sfPort = await listen(fake);
  t.after(() => fake.close());

  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());

  const saved = { ...process.env };
  t.after(() => { process.env = saved; });
  Object.assign(process.env, KEYS, {
    JWT_SECRET: 'safepay-test-secret',
    SAFEPAY_API_BASE_URL: `http://127.0.0.1:${sfPort}`,
    FRONTEND_ORIGIN: 'https://web.serviqo.test',
    RATE_LIMIT_DISABLED: 'true',
  });
  safepay._resetPassportCache();

  const mongoose = require('mongoose');
  await mongoose.connect(mongo.getUri());
  t.after(() => mongoose.disconnect());

  const User = require('../models/User');
  const Job = require('../models/Job');
  const Bid = require('../models/Bid');
  const Payment = require('../models/Payment');
  const Payout = require('../models/Payout');
  const { createToken } = require('../services/auth');
  const { app } = require('../app');
  await Payment.syncIndexes();

  const customer = await User.create({ name: 'Ayesha', phone: '+923001112233', password: 'x'.repeat(60), role: 'customer', isVerified: true });
  const worker = await User.create({ name: 'Bilal', phone: '+923004445566', password: 'x'.repeat(60), role: 'worker', isVerified: true });
  const makeJob = async (title, amount) => {
    const job = await Job.create({
      title, description: `${title} — full description of the work needed.`, category: 'Plumbing',
      budgetRange: '1,000 - 10,000 PKR', urgency: 'today', location: { city: 'Lahore', area: 'Model Town' },
      customer: customer._id, status: 'active', assignedWorker: worker._id,
    });
    const bid = await Bid.create({ job: job._id, worker: worker._id, amount, proposal: 'I can do it.', status: 'accepted' });
    await Job.updateOne({ _id: job._id }, { $set: { acceptedBid: bid._id } });
    return job;
  };
  const job = await makeJob('Fix leaking kitchen sink', 3500);

  const server = http.createServer(app);
  const port = await listen(server);
  t.after(() => server.close());
  const api = `http://127.0.0.1:${port}/api`;
  const auth = (user) => ({ Authorization: `Bearer ${createToken(user)}`, 'Content-Type': 'application/json', 'X-Client-Platform': 'flutter' });
  const signed = (event) => {
    const body = JSON.stringify(event);
    return { body, sig: crypto.createHmac('sha512', KEYS.SAFEPAY_WEBHOOK_SECRET).update(body).digest('hex') };
  };

  // Quote advertises Safepay sandbox.
  const quote = await (await fetch(`${api}/payments/jobs/${job._id}/quote`, { headers: auth(customer) })).json();
  assert.deepEqual(quote.gateway, { gateway: 'safepay', enabled: true, environment: 'sandbox' });

  // Workers cannot pay.
  assert.equal((await fetch(`${api}/payments/jobs/${job._id}`, { method: 'POST', headers: auth(worker), body: '{}' })).status, 403);

  // Start (mobile): Safepay gets the bid amount in paisa, never the client's.
  const startRes = await fetch(`${api}/payments/jobs/${job._id}`, { method: 'POST', headers: auth(customer), body: JSON.stringify({ client: 'mobile', amount: 1 }) });
  assert.equal(startRes.status, 201);
  const start = await startRes.json();
  const created = requests.find((r) => r.url === '/order/payments/v3/');
  assert.equal(created.body.amount, 350000);
  assert.equal(created.body.merchant_api_key, KEYS.SAFEPAY_API_KEY);
  assert.equal(created.body.metadata.order_id, start.reference);
  const checkout = new URL(start.checkoutUrl);
  assert.equal(checkout.pathname, '/embedded/');
  assert.equal(checkout.searchParams.get('tracker'), 'track_1');
  assert.equal(checkout.searchParams.get('tbt'), 'tbt_sandbox');
  assert.equal(checkout.searchParams.get('redirect_url'), `http://127.0.0.1:${port}/api/payments/safepay/return/${start.paymentId}`);
  assert.ok(!start.checkoutUrl.includes(KEYS.SAFEPAY_SECRET_KEY), 'secret never reaches the client');
  const pending = await Payment.findById(start.paymentId);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.isSimulated, true);
  assert.equal(pending.gatewayTracker, 'track_1');

  // A forged return (tracker still open on Safepay) changes nothing.
  const early = await fetch(`${api}/payments/safepay/return/${start.paymentId}?tracker=track_1`, { redirect: 'manual' });
  assert.match(early.headers.get('location'), /status=pending/);
  assert.equal((await Payment.findById(start.paymentId)).status, 'pending');
  // A redirect that matches nothing shows "unknown".
  const nothing = await fetch(`${api}/payments/safepay/return?tracker=track_999`, { redirect: 'manual' });
  assert.match(nothing.headers.get('location'), /status=unknown/);

  // Unsigned webhook is rejected.
  const unsigned = await fetch(`${api}/payments/safepay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SFPY-SIGNATURE': 'bad' }, body: '{"type":"payment.succeeded","data":{"tracker":"track_1"}}' });
  assert.equal(unsigned.status, 401);

  // Customer pays on Safepay; Safepay redirects back. Even an old-style
  // URL garbled by a second "?" (paymentId=…?tracker=…) is matched.
  trackers.get('track_1').state = 'TRACKER_ENDED';
  const ret = await fetch(`${api}/payments/safepay/return?paymentId=${start.paymentId}?tracker=track_1`, { redirect: 'manual' });
  assert.equal(ret.status, 303);
  assert.match(ret.headers.get('location'), /^\/api\/payments\/safepay\/done\?status=succeeded&paymentId=/);
  const paid = await Payment.findById(start.paymentId);
  assert.equal(paid.status, 'succeeded');
  assert.equal(paid.instrumentLabel, 'Safepay · Card');
  assert.equal(paid.gatewayState, 'TRACKER_ENDED');
  assert.ok(paid.receiptNumber);
  assert.equal((await Job.findById(job._id)).paymentStatus, 'paid');

  // The signed webhook for the same payment is accepted and idempotent.
  const ev = signed({ token: 'evt_1', type: 'payment.succeeded', data: { tracker: 'track_1', state: 'TRACKER_ENDED', amount: 350000 } });
  const hook = await fetch(`${api}/payments/safepay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SFPY-SIGNATURE': ev.sig }, body: ev.body });
  assert.equal(hook.status, 200);
  assert.equal(await Payment.countDocuments({ job: job._id, status: 'succeeded' }), 1);

  // Receipt is clearly labelled as sandbox.
  const receipt = await (await fetch(`${api}/payments/${start.paymentId}`, { headers: auth(customer) })).json();
  assert.equal(receipt.payment.environment, 'sandbox');
  assert.match(receipt.payment.notice, /sandbox/i);
  assert.equal((await fetch(`${api}/payments/jobs/${job._id}`, { method: 'POST', headers: auth(customer), body: '{}' })).status, 409);

  // Web checkout that the customer cancels → back to the web job page.
  const job2 = await makeJob('Install ceiling fan', 1500);
  const s2 = await (await fetch(`${api}/payments/jobs/${job2._id}`, { method: 'POST', headers: auth(customer), body: JSON.stringify({ client: 'web' }) })).json();
  const cancel = await fetch(`${api}/payments/safepay/cancel/${s2.paymentId}`, { redirect: 'manual' });
  assert.equal(cancel.headers.get('location'), `https://web.serviqo.test/customer/job/${job2._id}?payment=failed&paymentId=${s2.paymentId}`);
  assert.equal((await Payment.findById(s2.paymentId)).failureReason, 'Payment was cancelled on Safepay');

  // Paid but the redirect never arrived: reopening the job page settles it.
  const s5job = await makeJob('Replace tap washer', 1200);
  const s5 = await (await fetch(`${api}/payments/jobs/${s5job._id}`, { method: 'POST', headers: auth(customer), body: '{}' })).json();
  trackers.get((await Payment.findById(s5.paymentId)).gatewayTracker).state = 'TRACKER_ENDED';
  const q5 = await (await fetch(`${api}/payments/jobs/${s5job._id}/quote`, { headers: auth(customer) })).json();
  assert.equal(q5.paid, true);

  // Paid via webhook only (customer closed the browser): status check also settles.
  const s3 = await (await fetch(`${api}/payments/jobs/${job2._id}`, { method: 'POST', headers: auth(customer), body: '{}' })).json();
  const tracker3 = (await Payment.findById(s3.paymentId)).gatewayTracker;
  trackers.get(tracker3).state = 'TRACKER_ENDED';
  const st = await (await fetch(`${api}/payments/${s3.paymentId}/status`, { headers: auth(customer) })).json();
  assert.equal(st.status, 'succeeded');

  // Amount mismatch on Safepay is never accepted as paid.
  const job3 = await makeJob('Paint one room', 6000);
  const s4 = await (await fetch(`${api}/payments/jobs/${job3._id}`, { method: 'POST', headers: auth(customer), body: '{}' })).json();
  const tr4 = trackers.get((await Payment.findById(s4.paymentId)).gatewayTracker);
  Object.assign(tr4, { state: 'TRACKER_ENDED', paidAmount: 100 });
  const original = console.error;
  console.error = () => {};
  try {
    const st4 = await (await fetch(`${api}/payments/${s4.paymentId}/status`, { headers: auth(customer) })).json();
    assert.equal(st4.status, 'failed');
  } finally {
    console.error = original;
  }

  // ── Worker withdrawals (sandbox completes at once) ──
  const wallet = await (await fetch(`${api}/payouts/mine`, { headers: auth(worker) })).json();
  assert.equal(wallet.balance.available, 3150 + 1350 + 1080);
  assert.equal(wallet.environment, 'sandbox');
  const tooMuch = await fetch(`${api}/payouts`, { method: 'POST', headers: auth(worker), body: JSON.stringify({ amount: 9000, method: 'jazzcash', accountTitle: 'Bilal Ahmed', accountNumber: '03004445566' }) });
  assert.equal(tooMuch.status, 400);
  assert.match((await tooMuch.json()).error, /5,580/);
  assert.equal((await fetch(`${api}/payouts`, { method: 'POST', headers: auth(worker), body: JSON.stringify({ amount: 1000, method: 'bank', bankName: 'HBL', accountTitle: 'Bilal', accountNumber: '123' }) })).status, 400);
  assert.equal((await fetch(`${api}/payouts`, { method: 'POST', headers: auth(customer), body: '{}' })).status, 403);
  const wd = await fetch(`${api}/payouts`, { method: 'POST', headers: auth(worker), body: JSON.stringify({ amount: 2000, method: 'bank', bankName: 'HBL', accountTitle: 'Bilal Ahmed', accountNumber: 'PK36SCBL0000001123456702' }) });
  assert.equal(wd.status, 201);
  const wdBody = await wd.json();
  assert.equal(wdBody.payout.status, 'pending', 'held for admin review');
  assert.match(wdBody.message, /24 hours/);
  assert.ok(new Date(wdBody.payout.expectedBy) > new Date());
  assert.equal(wdBody.payout.isSimulated, true);
  assert.equal(wdBody.payout.accountLast4, '6702');
  assert.equal(wdBody.balance.available, 3580);
  assert.equal(wdBody.balance.pending, 2000);
  // Admin sends it from the company account and records the reference.
  const adminToken = createToken({ _id: '000000000000000000000001', phone: '+920000000001', role: 'admin' });
  const adminHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };
  const queue = await (await fetch(`${api}/payouts?status=pending`, { headers: adminHeaders })).json();
  assert.equal(queue.payouts.length, 1);
  const analytics = await (await fetch(`${api}/admin/analytics`, { headers: adminHeaders })).json();
  assert.equal(analytics.pendingPayouts, 1);
  assert.equal((await fetch(`${api}/payouts/${wdBody.payout._id}`, { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ action: 'complete' }) })).status, 400, 'reference required');
  const sent = await fetch(`${api}/payouts/${wdBody.payout._id}`, { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ action: 'complete', transferReference: 'IBFT-778812' }) });
  assert.equal((await sent.json()).payout.status, 'completed');
  assert.equal((await fetch(`${api}/payouts/${wdBody.payout._id}`, { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ action: 'complete', transferReference: 'again' }) })).status, 409);
  assert.equal(JSON.stringify(await Payout.findById(wdBody.payout._id).lean()).includes('1123456702'), false, 'full account never stored');
  const wallet2 = await fetch(`${api}/payouts`, { method: 'POST', headers: auth(worker), body: JSON.stringify({ amount: 500, method: 'easypaisa', accountTitle: 'Bilal Ahmed', accountNumber: '+923004445566' }) });
  assert.equal(wallet2.status, 201);
  assert.equal((await wallet2.json()).payout.destination, 'Easypaisa ••5566');

  // Without keys: a clear 503, not a crash.
  delete process.env.SAFEPAY_SECRET_KEY;
  const job4 = await makeJob('Fix door hinge', 1000);
  assert.equal((await fetch(`${api}/payments/jobs/${job4._id}`, { method: 'POST', headers: auth(customer), body: '{}' })).status, 503);
});
