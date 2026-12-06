// Module 6 end to end: simulated payments over HTTP against a real (in-memory)
// MongoDB, plus the dispute flow that depends on a hired job.
//
// Run with: npm run test:e2e

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.PRICING_AI_ENABLED = 'false';
process.env.ASSISTANT_AI_ENABLED = 'false';
process.env.RATE_LIMIT_DISABLED = 'true';

const { createHarness } = require('./helpers');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const Payment = require('../models/Payment');
const Notification = require('../models/Notification');

const h = createHarness('serviqo_module6_e2e');
test.before(h.start);
test.after(h.stop);

const VISA_OK = { method: 'card', cardNumber: '4242 4242 4242 4242', expiry: '12/40', cvc: '123', cardholderName: 'Test Customer' };
const VISA_DECLINED = { ...VISA_OK, cardNumber: '4000 0000 0000 0002' };

async function hiredJob(customer, worker, amount, status = 'active') {
  const job = await Job.create({
    title: 'Fix kitchen tap', description: 'Kitchen tap is leaking and needs a new cartridge.',
    category: 'Plumbing', budgetRange: '2,000 - 10,000 PKR', urgency: 'today',
    location: { city: 'Lahore', area: 'DHA' }, customer: customer.user._id, status,
  });
  const bid = await Bid.create({ job: job._id, worker: worker.user._id, amount, proposal: 'I will replace the cartridge.', status: 'accepted' });
  job.assignedWorker = worker.user._id;
  job.acceptedBid = bid._id;
  await job.save();
  return job;
}

// Module 6 now uses Safepay hosted checkout, which cannot be exercised end to
// end without live sandbox credentials and network access. The Safepay flow
// (checkout, redirect, cancel, webhook, status, withdrawals) is covered by the
// mocked integration test in test/safepay.test.js instead.
test.skip('Module 6: Safepay payments (covered by test/safepay.test.js)', async (t) => {
  if (h.skipReason) {
    t.skip(h.skipReason);
    return;
  }
  const customer = await h.createUser('customer');
  const worker = await h.createUser('worker');
  const outsider = await h.createUser('customer');
  const admin = await h.createUser('admin');
  const job = await hiredJob(customer, worker, 4500);

  await t.test('quote shows the commission breakdown from the accepted bid', async () => {
    const res = await h.api(`/payments/jobs/${job._id}/quote`, { token: customer.token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.paid, false);
    assert.deepEqual(
      { amount: res.body.quote.amount, fee: res.body.quote.commissionAmount, payout: res.body.quote.workerPayout },
      { amount: 4500, fee: 450, payout: 4050 },
    );
    assert.match(res.body.notice, /no real funds/i);
  });

  await t.test('only the job owner can quote or pay', async () => {
    assert.equal((await h.api(`/payments/jobs/${job._id}/quote`, { token: outsider.token })).status, 403);
    assert.equal((await h.api(`/payments/jobs/${job._id}`, { token: outsider.token, method: 'POST', body: VISA_OK })).status, 403);
    assert.equal((await h.api(`/payments/jobs/${job._id}`, { token: worker.token, method: 'POST', body: VISA_OK })).status, 403);
    assert.equal((await h.api('/payments/jobs/not-an-id/quote', { token: customer.token })).status, 400);
  });

  await t.test('an open job cannot be paid', async () => {
    const open = await Job.create({
      title: 'Paint one room', description: 'Paint a 12 by 12 bedroom in a light colour.', category: 'Painting',
      budgetRange: '2,000 - 10,000 PKR', urgency: 'flexible', location: { city: 'Lahore', area: 'Johar Town' }, customer: customer.user._id,
    });
    const res = await h.api(`/payments/jobs/${open._id}`, { token: customer.token, method: 'POST', body: VISA_OK });
    assert.equal(res.status, 400);
  });

  await t.test('invalid card details are rejected without recording a payment', async () => {
    const res = await h.api(`/payments/jobs/${job._id}`, { token: customer.token, method: 'POST', body: { ...VISA_OK, cardNumber: '1234' } });
    assert.equal(res.status, 400);
    assert.equal(await Payment.countDocuments({ job: job._id }), 0);
  });

  await t.test('a declined card is recorded as a failed attempt (402)', async () => {
    const res = await h.api(`/payments/jobs/${job._id}`, { token: customer.token, method: 'POST', body: VISA_DECLINED });
    assert.equal(res.status, 402);
    assert.equal(res.body.payment.status, 'failed');
    assert.equal(res.body.payment.receiptNumber, null);
    assert.equal((await Job.findById(job._id)).paymentStatus, 'unpaid');
  });

  let paymentId;
  await t.test('a client-supplied amount is ignored; the accepted bid is charged', async () => {
    const res = await h.api(`/payments/jobs/${job._id}`, { token: customer.token, method: 'POST', body: { ...VISA_OK, amount: 1 } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payment.amount, 4500);
    assert.equal(res.body.payment.status, 'succeeded');
    assert.equal(res.body.payment.instrumentLabel, 'Visa •••• 4242');
    assert.equal(res.body.payment.isSimulated, true);
    assert.match(res.body.payment.receiptNumber, /^RCPT-/);
    paymentId = res.body.payment._id;
    assert.equal((await Job.findById(job._id)).paymentStatus, 'paid');
  });

  await t.test('no full card number is stored anywhere', async () => {
    const raw = JSON.stringify(await Payment.find({ job: job._id }).lean());
    assert.equal(raw.includes('4242424242424242'), false);
    assert.equal(raw.includes('"123"'), false, 'CVC is never stored');
  });

  await t.test('a job cannot be paid twice, even concurrently', async () => {
    const again = await h.api(`/payments/jobs/${job._id}`, { token: customer.token, method: 'POST', body: VISA_OK });
    assert.equal(again.status, 409);

    const job2 = await hiredJob(customer, worker, 8000);
    const results = await Promise.all(Array.from({ length: 4 }, () => h.api(`/payments/jobs/${job2._id}`, { token: customer.token, method: 'POST', body: VISA_OK })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, results.map((r) => r.status).join(','));
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409));
    assert.equal(await Payment.countDocuments({ job: job2._id, status: 'succeeded' }), 1);
  });

  await t.test('the worker is notified with the net payout', async () => {
    const note = await Notification.findOne({ recipient: worker.user._id, type: 'payment_received' }).lean();
    assert.ok(note);
    assert.match(note.message, /4,050/);
  });

  await t.test('receipt access: customer, paid worker and admin only', async () => {
    const asCustomer = await h.api(`/payments/${paymentId}`, { token: customer.token });
    assert.equal(asCustomer.status, 200);
    assert.equal(asCustomer.body.payment.worker.phone, undefined, 'phones hidden from non-admins');
    assert.equal((await h.api(`/payments/${paymentId}`, { token: worker.token })).status, 200);
    const asAdmin = await h.api(`/payments/${paymentId}`, { token: admin.token });
    assert.equal(asAdmin.status, 200);
    assert.ok(asAdmin.body.payment.customer.phone);
    assert.equal((await h.api(`/payments/${paymentId}`, { token: outsider.token })).status, 404);
  });

  await t.test('history: customer sees attempts, worker sees only payouts', async () => {
    const mine = await h.api('/payments/mine', { token: customer.token });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.summary.transactions, 2);
    assert.equal(mine.body.summary.failedAttempts, 1);
    assert.equal(mine.body.summary.totalAmount, 12500);

    const earnings = await h.api('/payments/mine', { token: worker.token });
    assert.equal(earnings.body.payments.every((p) => p.status === 'succeeded'), true);
    assert.equal(earnings.body.summary.totalPayout, 4050 + 7360);
  });

  await t.test('admin sees all transactions and platform revenue', async () => {
    assert.equal((await h.api('/payments', { token: customer.token })).status, 403);
    const res = await h.api('/payments', { token: admin.token });
    assert.equal(res.status, 200);
    assert.equal(res.body.summary.platformRevenue, 450 + 640);
    assert.equal(res.body.summary.failedAttempts, 1);
    const failedOnly = await h.api('/payments?status=failed', { token: admin.token });
    assert.equal(failedOnly.body.payments.length, 1);
    const paidJobs = await h.api('/admin/jobs?paymentStatus=paid', { token: admin.token });
    assert.equal(paidJobs.body.total, 2);
    assert.equal(paidJobs.body.statusCounts.active >= 2, true);
  });
});

test('Module 8: dispute lifecycle with notifications', async (t) => {
  if (h.skipReason) {
    t.skip(h.skipReason);
    return;
  }
  const customer = await h.createUser('customer');
  const worker = await h.createUser('worker');
  const admin = await h.createUser('admin');
  const job = await hiredJob(customer, worker, 3000, 'completed');

  const raised = await h.api('/disputes', { token: customer.token, method: 'POST', body: { jobId: job._id, reason: 'Poor quality of work', description: 'Tap still leaks.' } });
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  assert.equal(String(raised.body.dispute.against), String(worker.user._id));
  assert.ok(await Notification.exists({ recipient: worker.user._id, type: 'dispute_raised' }));

  const duplicate = await h.api('/disputes', { token: customer.token, method: 'POST', body: { jobId: job._id, reason: 'Again' } });
  assert.equal(duplicate.status, 409);

  const id = raised.body.dispute._id;
  assert.equal((await h.api(`/admin/disputes/${id}/resolve`, { token: admin.token, method: 'PUT', body: { status: 'hacked' } })).status, 400);
  assert.equal((await h.api(`/admin/disputes/${id}/resolve`, { token: admin.token, method: 'PUT', body: { status: 'resolved' } })).status, 400, 'resolution note required');
  assert.equal((await h.api('/admin/disputes/not-an-id/resolve', { token: admin.token, method: 'PUT', body: { status: 'under-review' } })).status, 400);

  const review = await h.api(`/admin/disputes/${id}/resolve`, { token: admin.token, method: 'PUT', body: { status: 'under-review' } });
  assert.equal(review.status, 200);
  assert.equal(review.body.dispute.status, 'under-review');

  const resolved = await h.api(`/admin/disputes/${id}/resolve`, { token: admin.token, method: 'PUT', body: { status: 'resolved', resolution: 'Worker agreed to return and fix the leak.' } });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.dispute.resolution, 'Worker agreed to return and fix the leak.');
  for (const party of [customer, worker]) {
    assert.ok(await Notification.exists({ recipient: party.user._id, type: 'dispute_update' }), 'both parties notified');
  }

  const again = await h.api('/disputes', { token: customer.token, method: 'POST', body: { jobId: job._id, reason: 'New problem after fix' } });
  assert.equal(again.status, 201, 'a new dispute is allowed once the previous one is closed');

  const list = await h.api('/admin/disputes', { token: admin.token });
  assert.equal(list.body.disputes.length, 2);
});
