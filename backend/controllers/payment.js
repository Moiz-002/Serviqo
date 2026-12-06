// Module 6: payments and transaction management, processed by Safepay.
// The customer pays the accepted bid amount for a hired job on Safepay's
// hosted checkout; the platform commission is deducted from the worker's
// payout. Every attempt (pending, paid or failed) is recorded, and each
// outcome is confirmed with Safepay's API before it is trusted.

const mongoose = require('mongoose');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const Payment = require('../models/Payment');
const { calculateCommission, getCommissionRules } = require('../services/commission');
const { generateReference } = require('../services/paymentGateway');
const safepay = require('../services/safepay');
const { emitToUsers, notifySafely } = require('../services/realtime');

const PAYABLE_STATUSES = ['active', 'completed'];
// Records created by the earlier demo gateway keep their own notice.
const DEMO_NOTICE = 'Simulated transaction for demonstration only. No real funds were transferred.';
const SANDBOX_NOTICE = 'Safepay sandbox transaction. No real money was transferred.';

// live | sandbox | demo (records from the earlier demo gateway).
function paymentEnvironment(p) {
  if (p.gateway !== 'safepay') return 'demo';
  return p.gatewayEnvironment === 'production' ? 'live' : 'sandbox';
}

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value);

function formatPKR(amount) {
  return `PKR ${Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function toReceipt(payment) {
  const p = payment.toObject ? payment.toObject() : payment;
  const environment = paymentEnvironment(p);
  return {
    _id: p._id,
    reference: p.reference,
    receiptNumber: p.receiptNumber || null,
    status: p.status,
    failureReason: p.failureReason || null,
    job: p.job,
    customer: p.customer,
    worker: p.worker,
    amount: p.amount,
    currency: p.currency,
    commissionRate: p.commissionRate,
    commissionAmount: p.commissionAmount,
    workerPayout: p.workerPayout,
    commissionTier: p.commissionTier,
    method: p.method,
    instrumentLabel: p.instrumentLabel,
    gateway: p.gateway || 'simulated',
    gatewayTracker: p.gatewayTracker || null,
    isSimulated: p.isSimulated !== false,
    environment,
    notice: p.isSimulated === false ? null : (environment === 'sandbox' ? SANDBOX_NOTICE : DEMO_NOTICE),
    paidAt: p.paidAt || null,
    createdAt: p.createdAt,
  };
}

// Loads the job and accepted bid a customer is allowed to pay for.
async function loadPayableJob(jobId, customerId) {
  if (!isObjectId(jobId)) return { status: 400, error: 'Invalid job ID' };
  const job = await Job.findById(jobId).select('title status customer assignedWorker acceptedBid paymentStatus');
  if (!job) return { status: 404, error: 'Job not found' };
  if (String(job.customer) !== String(customerId)) return { status: 403, error: 'Forbidden' };
  if (!PAYABLE_STATUSES.includes(job.status) || !job.acceptedBid || !job.assignedWorker) {
    return { status: 400, error: 'You can pay once a worker has been hired for this job' };
  }
  const bid = await Bid.findById(job.acceptedBid).select('amount worker status');
  if (!bid || bid.status !== 'accepted') return { status: 400, error: 'This job has no accepted proposal to pay for' };
  return { job, bid };
}

async function getCommissionRulesHandler(req, res) {
  return res.json({ rules: getCommissionRules(), gateway: safepay.publicStatus() });
}

async function getPaymentQuote(req, res) {
  const loaded = await loadPayableJob(req.params.jobId, req.user._id);
  if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
  const { job, bid } = loaded;

  // A checkout may have been paid without the redirect reaching us (closed
  // tab, local testing without webhooks): confirm open ones with Safepay.
  const open = await Payment.find({ job: job._id, status: 'pending', gateway: 'safepay' }).limit(3);
  for (const pending of open) {
    // eslint-disable-next-line no-await-in-loop
    await settleFromSafepay(pending, 'status-check');
  }

  const existing = await Payment.findOne({ job: job._id, status: 'succeeded' })
    .populate('worker', 'name')
    .populate('job', 'title');
  return res.json({
    jobId: job._id,
    jobTitle: job.title,
    paid: Boolean(existing),
    payment: existing ? toReceipt(existing) : null,
    quote: calculateCommission(bid.amount),
    gateway: safepay.publicStatus(),
  });
}

// Public base URL of this API (for Safepay's redirect and cancel URLs).
function apiBase(req) {
  const configured = (process.env.PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  return configured || `${req.protocol}://${req.get('host')}`;
}

function frontendOrigin() {
  return (process.env.FRONTEND_ORIGIN || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
}

// POST /payments/jobs/:jobId  { client: 'web' | 'mobile' }
// Creates a pending payment and a Safepay session; returns the checkout URL.
async function startPayment(req, res) {
  const config = safepay.getConfig();
  if (!safepay.isConfigured(config)) {
    return res.status(503).json({ error: 'Online payments are not available yet. Please try again later.' });
  }
  const loaded = await loadPayableJob(req.params.jobId, req.user._id);
  if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
  const { job, bid } = loaded;

  if (job.paymentStatus === 'paid' || await Payment.exists({ job: job._id, status: 'succeeded' })) {
    return res.status(409).json({ error: 'This job has already been paid' });
  }

  // A pending checkout may in fact have been paid: settle those first.
  const open = await Payment.find({ job: job._id, status: 'pending', gateway: 'safepay' });
  for (const pending of open) {
    // eslint-disable-next-line no-await-in-loop
    const settled = await settleFromSafepay(pending, 'status-check', { cancelIfOpen: true });
    if (settled?.status === 'succeeded') return res.status(409).json({ error: 'This job has already been paid' });
  }

  // The amount always comes from the accepted bid, never from the client.
  const breakdown = calculateCommission(bid.amount);
  const reference = generateReference('SP');
  let tracker;
  let tbt;
  try {
    tracker = await safepay.createTracker({ amount: breakdown.amount, orderId: reference }, { config });
    tbt = await safepay.passportToken({ config });
  } catch (error) {
    return res.status(error.status || 502).json({ error: error.message });
  }

  const payment = await Payment.create({
    job: job._id,
    bid: bid._id,
    customer: job.customer,
    worker: job.assignedWorker,
    amount: breakdown.amount,
    currency: breakdown.currency,
    commissionRate: breakdown.commissionRate,
    commissionAmount: breakdown.commissionAmount,
    workerPayout: breakdown.workerPayout,
    commissionTier: breakdown.tierLabel,
    method: 'safepay',
    instrumentLabel: 'Safepay',
    status: 'pending',
    reference,
    // Only live Safepay moves real money.
    isSimulated: config.environment !== 'production',
    gateway: 'safepay',
    gatewayEnvironment: config.environment,
    gatewayTracker: tracker,
    client: req.body?.client === 'mobile' ? 'mobile' : 'web',
  });

  const base = apiBase(req);
  return res.status(201).json({
    paymentId: payment._id,
    reference: payment.reference,
    amount: payment.amount,
    currency: payment.currency,
    checkoutUrl: safepay.checkoutUrl({
      tracker,
      tbt,
      orderId: reference,
      // Payment ID in the path: Safepay appends its own ?tracker=… query.
      redirectUrl: `${base}/api/payments/safepay/return/${payment._id}`,
      cancelUrl: `${base}/api/payments/safepay/cancel/${payment._id}`,
    }, config),
    // The mobile app closes its in-app browser when it reaches this path.
    returnPath: '/api/payments/safepay/done',
    gateway: safepay.publicStatus(config),
  });
}

// Marks a pending payment paid. Idempotent: the redirect, the webhook and
// status checks may all arrive, in any order.
async function markSucceeded(payment, result, via) {
  let updated;
  try {
    updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: 'pending' },
      { $set: {
        status: 'succeeded',
        receiptNumber: generateReference('RCPT'),
        paidAt: new Date(),
        gatewayState: result.state,
        completedVia: via,
        ...(result.paymentName ? { instrumentLabel: `Safepay · ${result.paymentName}`.slice(0, 80) } : {}),
      } },
      { new: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    // Another checkout for this job already succeeded: needs a refund.
    console.error('[safepay] duplicate successful payment, refund required', { tracker: payment.gatewayTracker });
    return Payment.findOneAndUpdate(
      { _id: payment._id, status: 'pending' },
      { $set: { status: 'failed', gatewayState: result.state, failureReason: 'This job was already paid; this charge will be refunded' } },
      { new: true },
    );
  }
  if (!updated) return Payment.findById(payment._id);

  const job = await Job.findByIdAndUpdate(updated.job, { $set: { paymentStatus: 'paid' } }, { new: true }).select('title');
  emitToUsers([updated.customer, updated.worker], 'payment:completed', {
    jobId: String(updated.job),
    paymentId: String(updated._id),
  });
  await notifySafely(updated.worker, {
    type: 'payment_received',
    title: updated.isSimulated ? 'Payment received (sandbox)' : 'Payment received',
    message: `${formatPKR(updated.workerPayout)} for "${job?.title || 'your job'}" after a ${formatPKR(updated.commissionAmount)} platform fee.`,
    href: '/worker/earnings',
  });
  return updated;
}

async function markFailed(payment, reason, state, via) {
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: 'pending' },
    { $set: { status: 'failed', failureReason: String(reason).slice(0, 200), gatewayState: state, completedVia: via } },
    { new: true },
  );
  return updated || Payment.findById(payment._id);
}

/**
 * Asks Safepay for the tracker's state and applies it. Paid only when the
 * tracker has ended and the amount matches. With cancelIfOpen, an unpaid
 * tracker is closed as "not completed" (customer cancelled or abandoned).
 */
async function settleFromSafepay(payment, via, { cancelIfOpen = false, reason } = {}) {
  if (!payment || payment.status !== 'pending' || !payment.gatewayTracker) return payment;
  let result;
  try {
    result = await safepay.fetchTracker(payment.gatewayTracker);
  } catch (error) {
    console.warn('[safepay] tracker lookup failed', { tracker: payment.gatewayTracker, message: error.message });
    return payment;
  }
  if (result.paid) {
    if (result.amount !== null && Math.abs(result.amount - payment.amount) > 0.01) {
      console.error('[safepay] amount mismatch', { tracker: payment.gatewayTracker, paid: result.amount, expected: payment.amount });
      return markFailed(payment, 'Paid amount did not match the agreed amount', result.state, via);
    }
    return markSucceeded(payment, result, via);
  }
  if (cancelIfOpen) return markFailed(payment, reason || 'Checkout was not completed', result.state, via);
  return payment;
}

// Finds the payment a Safepay redirect belongs to. The payment ID is in the
// URL path; Safepay appends ?tracker=…. Neither is trusted for the outcome
// (that always comes from Safepay's API), only to find the record.
async function loadCallbackPayment(req) {
  const idSource = String(req.params.paymentId || req.query.paymentId || '');
  const id = (idSource.match(/[a-f0-9]{24}/i) || [])[0];
  if (id) {
    const byId = await Payment.findOne({ _id: id, gateway: 'safepay' });
    if (byId) return byId;
  }
  const trackerSource = String(req.query.tracker || req.body?.tracker || req.originalUrl || '');
  const tracker = (trackerSource.match(/track_[A-Za-z0-9-]+/) || [])[0];
  if (tracker) return Payment.findOne({ gatewayTracker: tracker, gateway: 'safepay' });
  return null;
}

function sendBack(res, payment) {
  const status = payment ? payment.status : 'unknown';
  if (payment && payment.client === 'web') {
    return res.redirect(303, `${frontendOrigin()}/customer/job/${payment.job}?payment=${encodeURIComponent(status)}&paymentId=${payment._id}`);
  }
  const query = new URLSearchParams({ status, ...(payment ? { paymentId: String(payment._id) } : {}) });
  return res.redirect(303, `/api/payments/safepay/done?${query}`);
}

// GET|POST /payments/safepay/return/:paymentId?tracker=…  (customer's browser after paying)
async function safepayReturn(req, res) {
  res.set('Cache-Control', 'no-store');
  const payment = await loadCallbackPayment(req);
  if (!payment) return sendBack(res, null);
  return sendBack(res, await settleFromSafepay(payment, 'return'));
}

// GET /payments/safepay/cancel/:paymentId  (customer left Safepay's page)
async function safepayCancel(req, res) {
  res.set('Cache-Control', 'no-store');
  const payment = await loadCallbackPayment(req);
  if (!payment) return sendBack(res, null);
  return sendBack(res, await settleFromSafepay(payment, 'cancel', {
    cancelIfOpen: true,
    reason: 'Payment was cancelled on Safepay',
  }));
}

// GET /payments/safepay/done  (final page; the app's in-app browser closes here)
function safepayDone(req, res) {
  res.set('Cache-Control', 'no-store');
  const pages = {
    succeeded: ['Payment successful', 'Your payment was received. A receipt is waiting in the Serviqo app.', true],
    failed: ['Payment not completed', 'The payment did not go through. No money was taken for this attempt.', false],
    pending: ['Payment processing', 'Safepay is still confirming your payment. Check the Serviqo app in a moment.', false],
  };
  const [title, message, success] = pages[String(req.query.status || '')]
    || ['Payment status unknown', 'We could not confirm this payment yet. Check the Serviqo app for its status.', false];
  return res.type('html').send(safepay.resultPage({ title, message, success }));
}

// POST /payments/safepay/webhook  (Safepay server → Serviqo, signed)
async function safepayWebhook(req, res) {
  const signature = req.get('x-sfpy-signature');
  if (!safepay.verifyWebhook(req.rawBody, signature)) {
    console.warn('[safepay] webhook rejected: invalid signature');
    return res.status(401).json({ received: false });
  }
  const event = req.body || {};
  const tracker = event.data?.tracker;
  const payment = tracker ? await Payment.findOne({ gatewayTracker: tracker, gateway: 'safepay' }) : null;
  if (!payment) return res.json({ received: true, matched: false });

  if (event.type === 'payment.failed') {
    // Confirm with Safepay: the shopper may have retried and paid.
    const latest = await settleFromSafepay(payment, 'webhook');
    if (latest?.status === 'pending') {
      await Payment.updateOne({ _id: payment._id, status: 'pending' }, {
        $set: { failureReason: String(event.data?.message || 'Payment failed').slice(0, 200) },
      });
    }
  } else if (['payment.succeeded', 'authorization.succeeded'].includes(event.type)) {
    await settleFromSafepay(payment, 'webhook');
  }
  return res.json({ received: true });
}

// GET /payments/:paymentId/status  (polled while the customer is on Safepay)
async function getPaymentStatus(req, res) {
  if (!isObjectId(req.params.paymentId)) return res.status(400).json({ error: 'Invalid payment ID' });
  let payment = await Payment.findOne({ _id: req.params.paymentId, customer: req.user._id });
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  // Works without webhooks (e.g. local testing): ask Safepay directly.
  if (payment.status === 'pending') payment = await settleFromSafepay(payment, 'status-check');
  await payment.populate([
    { path: 'job', select: 'title category' },
    { path: 'customer', select: 'name' },
    { path: 'worker', select: 'name' },
  ]);
  return res.json({ status: payment.status, payment: toReceipt(payment) });
}

function summarize(payments, role) {
  const succeeded = payments.filter((p) => p.status === 'succeeded');
  const sum = (key) => Math.round(succeeded.reduce((total, p) => total + (p[key] || 0), 0) * 100) / 100;
  return {
    transactions: succeeded.length,
    failedAttempts: payments.filter((p) => p.status === 'failed').length,
    totalAmount: sum('amount'),
    totalCommission: sum('commissionAmount'),
    totalPayout: sum('workerPayout'),
    currency: 'PKR',
    perspective: role,
  };
}

// Customer: every attempt they made. Worker: successful payouts only (the
// worker has no business seeing a customer's declined card).
async function getMyPayments(req, res) {
  const filter = req.user.role === 'worker'
    ? { worker: req.user._id, status: 'succeeded' }
    : { customer: req.user._id };
  const payments = await Payment.find(filter)
    .populate('job', 'title category')
    .populate('customer', 'name')
    .populate('worker', 'name')
    .sort({ createdAt: -1 })
    .limit(200);
  return res.json({
    payments: payments.map(toReceipt),
    summary: summarize(payments, req.user.role),
    gateway: safepay.publicStatus(),
  });
}

async function getPaymentById(req, res) {
  if (!isObjectId(req.params.paymentId)) return res.status(400).json({ error: 'Invalid payment ID' });
  const payment = await Payment.findById(req.params.paymentId)
    .populate('job', 'title category location')
    .populate('customer', 'name phone')
    .populate('worker', 'name phone');
  if (!payment) return res.status(404).json({ error: 'Payment not found' });

  const userId = String(req.user._id);
  const isCustomer = String(payment.customer?._id) === userId;
  const isWorker = String(payment.worker?._id) === userId && payment.status === 'succeeded';
  if (req.user.role !== 'admin' && !isCustomer && !isWorker) {
    return res.status(404).json({ error: 'Payment not found' });
  }

  const receipt = toReceipt(payment);
  // Phone numbers are shown to admins only.
  if (req.user.role !== 'admin') {
    receipt.customer = { _id: payment.customer?._id, name: payment.customer?.name };
    receipt.worker = { _id: payment.worker?._id, name: payment.worker?.name };
  }
  return res.json({ payment: receipt });
}

// Admin: all transactions with filters and platform revenue totals.
async function getAllPayments(req, res) {
  const filter = {};
  if (['pending', 'succeeded', 'failed'].includes(req.query.status)) filter.status = req.query.status;
  if (['safepay', 'card', 'jazzcash', 'easypaisa'].includes(req.query.method)) filter.method = req.query.method;
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const q = req.query.q.trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { reference: new RegExp(q, 'i') },
      { receiptNumber: new RegExp(q, 'i') },
      { gatewayTracker: new RegExp(q, 'i') },
      { gatewayTransactionId: new RegExp(q, 'i') },
    ];
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);

  const [payments, totals] = await Promise.all([
    Payment.find(filter)
      .populate('job', 'title category')
      .populate('customer', 'name')
      .populate('worker', 'name')
      .sort({ createdAt: -1 })
      .limit(limit),
    Payment.aggregate([
      { $group: {
        _id: '$status',
        count: { $sum: 1 },
        amount: { $sum: '$amount' },
        commission: { $sum: '$commissionAmount' },
        payout: { $sum: '$workerPayout' },
      } },
    ]),
  ]);

  const byStatus = Object.fromEntries(totals.map((row) => [row._id, row]));
  const ok = byStatus.succeeded || { count: 0, amount: 0, commission: 0, payout: 0 };
  return res.json({
    payments: payments.map(toReceipt),
    summary: {
      transactions: ok.count,
      failedAttempts: byStatus.failed?.count || 0,
      grossVolume: ok.amount,
      platformRevenue: ok.commission,
      workerPayouts: ok.payout,
      currency: 'PKR',
    },
    rules: getCommissionRules(),
    gateway: safepay.publicStatus(),
  });
}

module.exports = {
  getCommissionRules: getCommissionRulesHandler,
  getPaymentQuote,
  startPayment,
  safepayReturn,
  safepayCancel,
  safepayDone,
  safepayWebhook,
  getPaymentStatus,
  settleFromSafepay,
  getMyPayments,
  getPaymentById,
  getAllPayments,
  DEMO_NOTICE,
};
