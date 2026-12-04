// Whole-platform end-to-end test. It drives the shared backend the way the
// Flutter app does (bearer tokens from the response body, multipart uploads,
// device tokens, Socket.IO with a bearer token) through the core marketplace
// lifecycle: sign-up -> OTP -> login -> post job -> bid -> accept -> chat ->
// complete -> review -> dispute -> admin oversight, plus cross-cutting API
// contracts (health, JSON errors, security headers, authorization).
//
// Run with: npm run test:e2e

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.PRICING_AI_ENABLED = 'false';
process.env.ASSISTANT_AI_ENABLED = 'false';

const { createHarness } = require('./helpers');
const User = require('../models/User');

const h = createHarness('serviqo_platform_e2e');
test.before(h.start);
test.after(h.stop);

const MOBILE = { 'x-client-platform': 'flutter' };
const PASSWORD = 'Str0ng!Pass';

function loadSocketClient() {
  for (const candidate of ['socket.io-client', '../../frontend/node_modules/socket.io-client']) {
    try {
      return require(candidate);
    } catch {
      // try next location
    }
  }
  return null;
}

async function signUpAndVerify(role, phone, name) {
  const signup = await h.api('/auth/signup', { method: 'POST', headers: MOBILE, body: { name, phone, password: PASSWORD, role } });
  assert.equal(signup.status, 201, JSON.stringify(signup.body));
  const { otp } = await User.findById(signup.body.userId).select('otp').lean();
  const verified = await h.api('/auth/verify-otp', { method: 'POST', headers: MOBILE, body: { userId: signup.body.userId, otp } });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(typeof verified.body.token, 'string', 'mobile clients receive the JWT in the body');
  assert.equal(verified.body.tokenType, 'Bearer');
  return { userId: signup.body.userId, token: verified.body.token };
}

test('Serviqo platform end-to-end (Flutter-style client)', async (t) => {
  if (h.skipReason) {
    t.skip(h.skipReason);
    return;
  }

  await t.test('health, JSON errors and security headers', async () => {
    const health = await fetch(`${h.origin}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).database, 'up');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-powered-by'), null);

    const missing = await h.api('/does-not-exist');
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { error: 'Not found' });

    const malformed = await h.api('/auth/login', { method: 'POST', raw: '{"identifier":', headers: { 'content-type': 'application/json' } });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error, 'Malformed JSON body');

    const badId = await h.api('/jobs/public/not-an-id');
    assert.equal(badId.status, 400);
  });

  await t.test('admin accounts cannot be created without a configured secret', async () => {
    delete process.env.ADMIN_SECRET;
    const res = await h.api('/auth/create-admin', { method: 'POST', body: { name: 'Mallory', phone: '+923009999999', password: PASSWORD } });
    assert.equal(res.status, 403);
    assert.equal(await User.countDocuments({ role: 'admin' }), 0);
  });

  const customer = await signUpAndVerify('customer', '3001112233', 'Bilal Customer');
  const worker = await signUpAndVerify('worker', '3004445566', 'Usman Worker');
  await User.updateOne({ _id: worker.userId }, { cnicVerified: true, serviceCategory: 'Plumbing', city: 'Lahore', skills: ['Pipe fitting'] });

  await t.test('login issues a bearer token to mobile clients only', async () => {
    const web = await h.api('/auth/login', { method: 'POST', body: { identifier: '3001112233', password: PASSWORD } });
    assert.equal(web.status, 200);
    assert.equal(web.body.token, undefined, 'browsers rely on the httpOnly cookie');
    assert.match(web.headers.get('set-cookie'), /token=.*HttpOnly/i);

    const mobile = await h.api('/auth/login', { method: 'POST', headers: MOBILE, body: { identifier: '+923001112233', password: PASSWORD } });
    assert.equal(mobile.status, 200);
    assert.ok(mobile.body.token);
    const me = await h.api('/user/me', { token: mobile.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'customer');
    assert.equal(me.body.user.password, undefined);
    assert.equal(me.body.user.otp, undefined);

    const wrong = await h.api('/auth/login', { method: 'POST', headers: MOBILE, body: { identifier: '3001112233', password: 'Wrong!Pass1' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.token, undefined);
    assert.equal((await h.api('/user/me', { token: 'garbage' })).status, 401);
  });

  await t.test('push device tokens can be registered for Android and iOS', async () => {
    const res = await h.api('/notifications/device-token', { token: customer.token, method: 'POST', body: { token: 'f'.repeat(152), platform: 'ios' } });
    assert.equal(res.status, 200);
  });

  let job;
  await t.test('customer posts a job (multipart) and it appears publicly', async () => {
    const res = await h.api('/jobs', {
      token: customer.token,
      method: 'POST',
      form: {
        title: 'Replace leaking bathroom pipe',
        description: 'The pipe under the bathroom sink is leaking and the cabinet is getting wet.',
        category: 'Plumbing',
        city: 'Lahore',
        area: 'Gulberg III',
        urgency: 'today',
        budgetRange: '2,000 - 10,000 PKR',
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    job = res.body.job;
    assert.ok(job.pricingEstimate.max > 0, 'pricing estimate attached');

    const workerCannotPost = await h.api('/jobs', { token: worker.token, method: 'POST', form: { title: 'x' } });
    assert.equal(workerCannotPost.status, 403);

    const listing = await h.api('/jobs/public?city=Lahore&category=Plumbing');
    assert.equal(listing.status, 200);
    assert.ok(JSON.stringify(listing.body).includes(job._id));
    const detail = await h.api(`/jobs/public/${job._id}`);
    assert.equal(detail.body.job.customer, undefined, 'public job view hides the customer');
  });

  let bid;
  await t.test('worker bids, customer is notified and accepts', async () => {
    const res = await h.api('/bids', { token: worker.token, method: 'POST', body: { jobId: job._id, amount: 4500, proposal: 'I will replace the pipe section and reseal the joints.', estimatedDays: 1 } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    bid = res.body.bid;
    const duplicate = await h.api('/bids', { token: worker.token, method: 'POST', body: { jobId: job._id, amount: 4000, proposal: 'Second try at the same job.', estimatedDays: 1 } });
    assert.ok(duplicate.status >= 400 && duplicate.status < 500);

    const notifications = await h.api('/notifications', { token: customer.token });
    assert.ok(notifications.body.notifications.some((item) => item.type === 'bid_received'));
    assert.equal((await h.api(`/bids/job/${job._id}`, { token: worker.token })).status, 403);

    const accepted = await h.api(`/bids/${bid._id}/accept`, { token: customer.token, method: 'PUT' });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    const workerNotes = await h.api('/notifications', { token: worker.token });
    const acceptedNote = workerNotes.body.notifications.find((item) => item.type === 'bid_accepted');
    assert.equal(acceptedNote.href, `/jobs/${job._id}`);
  });

  await t.test('customer and hired worker chat; real-time delivery over Socket.IO with a bearer token', async (tt) => {
    const conversation = await h.api('/messages/conversations', { token: customer.token, method: 'POST', body: { participantId: worker.userId, jobId: job._id } });
    assert.equal(conversation.status, 200, JSON.stringify(conversation.body));
    const conversationId = conversation.body.conversation._id;

    const io = loadSocketClient();
    let received;
    let socket;
    if (io) {
      socket = io.io(h.origin, { transports: ['websocket'], extraHeaders: { authorization: `Bearer ${worker.token}` }, auth: { token: worker.token } });
      await new Promise((resolve, reject) => {
        socket.on('connect', resolve);
        socket.on('connect_error', reject);
      });
      received = new Promise((resolve) => socket.onAny((event, payload) => {
        if (/message/i.test(event)) resolve(payload);
      }));
    } else {
      tt.diagnostic('socket.io-client not installed; skipping real-time assertion');
    }

    const sent = await h.api(`/messages/conversations/${conversationId}`, { token: customer.token, method: 'POST', form: { text: 'When can you come?' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    if (socket) {
      const payload = await Promise.race([received, new Promise((_, reject) => setTimeout(() => reject(new Error('no socket event')), 3000))]);
      assert.match(JSON.stringify(payload), /When can you come/);
      socket.close();
    }
    const history = await h.api(`/messages/conversations/${conversationId}`, { token: worker.token });
    assert.equal(history.status, 200);
    assert.ok(history.body.messages.some((message) => /When can you come/.test(message.text || message.content)));

    const outsider = await signUpAndVerify('customer', '3007778899', 'Outsider');
    assert.equal((await h.api(`/messages/conversations/${conversationId}`, { token: outsider.token })).status, 404);
  });

  await t.test('job completion, review and rating', async () => {
    const early = await h.api('/reviews', { token: customer.token, method: 'POST', body: { jobId: job._id, rating: 5 } });
    assert.equal(early.status, 400);
    const complete = await h.api(`/jobs/${job._id}/complete`, { token: customer.token, method: 'PATCH' });
    assert.equal(complete.status, 200, JSON.stringify(complete.body));
    const review = await h.api('/reviews', { token: customer.token, method: 'POST', body: { jobId: job._id, rating: 5, comment: 'Quick and tidy work.' } });
    assert.equal(review.status, 201, JSON.stringify(review.body));
    const workerProfile = await h.api(`/workers/${worker.userId}`);
    assert.equal(workerProfile.status, 200);
    assert.equal(workerProfile.body.worker.rating, 5);
    assert.equal(workerProfile.body.worker.phone, undefined, 'public worker profile hides contact details');
  });

  await t.test('disputes are limited to the parties of a hired job', async () => {
    const outsider = await h.createUser('customer');
    const blocked = await h.api('/disputes', { token: outsider.token, method: 'POST', body: { jobId: job._id, reason: 'Not my job' } });
    assert.equal(blocked.status, 403);
    const raised = await h.api('/disputes', { token: worker.token, method: 'POST', body: { jobId: job._id, reason: 'Payment delayed', description: 'Customer has not paid yet.', againstUserId: worker.userId } });
    assert.equal(raised.status, 201, JSON.stringify(raised.body));
    assert.equal(String(raised.body.dispute.against), String(customer.userId), 'always raised against the other party');
  });

  await t.test('admin oversight endpoints are admin-only', async () => {
    const admin = await h.createUser('admin');
    assert.equal((await h.api('/admin/analytics', { token: customer.token })).status, 403);
    const analytics = await h.api('/admin/analytics', { token: admin.token });
    assert.equal(analytics.status, 200);
    const disputes = await h.api('/admin/disputes', { token: admin.token });
    assert.equal(disputes.status, 200);
    assert.ok(JSON.stringify(disputes.body).includes('Payment delayed'));
    const users = await h.api('/admin/users', { token: admin.token });
    assert.equal(users.status, 200);
    assert.ok(!JSON.stringify(users.body).includes('"password"'));
  });

  await t.test('suspended accounts lose access immediately', async () => {
    await User.updateOne({ _id: worker.userId }, { isActive: false });
    const res = await h.api('/bids/mine', { token: worker.token });
    assert.equal(res.status, 403);
    await User.updateOne({ _id: worker.userId }, { isActive: true });
  });

  await t.test('assistant is reachable from the same mobile session', async () => {
    const res = await h.api('/assistant/message', { token: customer.token, method: 'POST', body: { text: 'show my jobs', language: 'en' } });
    assert.equal(res.status, 200);
    assert.match(res.body.reply, /1 posted job/);
  });

  await t.test('auth endpoints are rate limited', async () => {
    process.env.RATE_LIMIT_DISABLED = 'false';
    process.env.AUTH_REQUESTS_PER_15_MIN = '30';
    let last;
    for (let attempt = 0; attempt < 31; attempt += 1) {
      last = await h.api('/auth/login', { method: 'POST', body: { identifier: '3000000000', password: 'Wrong!Pass1' } });
    }
    process.env.RATE_LIMIT_DISABLED = 'true';
    assert.equal(last.status, 429);
    assert.equal(last.body.code, 'RATE_LIMITED');
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  });
});
