// Module 6: simulated payment and transaction management.
// The customer pays the accepted bid amount for a hired job; the platform
// commission is deducted from the worker's payout. Every attempt (approved or
// declined) is recorded, and no real money moves.

const mongoose = require('mongoose');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const Payment = require('../models/Payment');
const { calculateCommission, getCommissionRules } = require('../services/commission');
const { processSimulatedPayment, generateReference } = require('../services/paymentGateway');
const { emitToUsers, notifySafely } = require('../services/realtime');

const PAYABLE_STATUSES = ['active', 'completed'];
const DEMO_NOTICE = 'Simulated transaction for demonstration only. No real funds were transferred.';

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value);

function formatPKR(amount) {
  return `PKR ${Number(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function toReceipt(payment) {
  const p = payment.toObject ? payment.toObject() : payment;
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
    isSimulated: true,
    notice: DEMO_NOTICE,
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
  return res.json({ rules: getCommissionRules(), notice: DEMO_NOTICE });
}

async function getPaymentQuote(req, res) {
  const loaded = await loadPayableJob(req.params.jobId, req.user._id);
  if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
  const { job, bid } = loaded;

  const existing = await Payment.findOne({ job: job._id, status: 'succeeded' })
    .populate('worker', 'name')
    .populate('job', 'title');
  return res.json({
    jobId: job._id,
    jobTitle: job.title,
    paid: Boolean(existing),
    payment: existing ? toReceipt(existing) : null,
    quote: calculateCommission(bid.amount),
    notice: DEMO_NOTICE,
  });
}

async function payForJob(req, res) {
  const loaded = await loadPayableJob(req.params.jobId, req.user._id);
  if (loaded.error) return res.status(loaded.status).json({ error: loaded.error });
  const { job, bid } = loaded;

  if (job.paymentStatus === 'paid' || await Payment.exists({ job: job._id, status: 'succeeded' })) {
    return res.status(409).json({ error: 'This job has already been paid' });
  }

  const { method, ...details } = req.body || {};
  const outcome = processSimulatedPayment(method, details);
  if (outcome.error) return res.status(400).json({ error: outcome.error });

  // The amount always comes from the accepted bid, never from the client.
  const breakdown = calculateCommission(bid.amount);
  const approved = outcome.approved;
  let payment;
  try {
    payment = await Payment.create({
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
      method,
      instrumentLabel: outcome.instrumentLabel,
      status: approved ? 'succeeded' : 'failed',
      failureReason: approved ? undefined : outcome.failureReason,
      reference: generateReference('SIM'),
      receiptNumber: approved ? generateReference('RCPT') : undefined,
      paidAt: approved ? new Date() : undefined,
    });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: 'This job has already been paid' });
    throw error;
  }

  if (!approved) {
    return res.status(402).json({ error: outcome.failureReason, payment: toReceipt(payment) });
  }

  await Job.updateOne({ _id: job._id }, { $set: { paymentStatus: 'paid' } });
  emitToUsers([job.customer, job.assignedWorker], 'payment:completed', {
    jobId: String(job._id),
    paymentId: String(payment._id),
  });
  await notifySafely(job.assignedWorker, {
    type: 'payment_received',
    title: 'Payment received (demo)',
    message: `${formatPKR(breakdown.workerPayout)} for "${job.title}" after a ${formatPKR(breakdown.commissionAmount)} platform fee. Simulated payment.`,
    href: '/worker/earnings',
  });

  const populated = await Payment.findById(payment._id)
    .populate('job', 'title category')
    .populate('customer', 'name')
    .populate('worker', 'name');
  return res.status(201).json({ message: 'Payment successful (simulated)', payment: toReceipt(populated) });
}

function summarize(payments, role) {
  const succeeded = payments.filter((p) => p.status === 'succeeded');
  const sum = (key) => Math.round(succeeded.reduce((total, p) => total + (p[key] || 0), 0) * 100) / 100;
  return {
    transactions: succeeded.length,
    failedAttempts: payments.length - succeeded.length,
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
    notice: DEMO_NOTICE,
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
  if (['succeeded', 'failed'].includes(req.query.status)) filter.status = req.query.status;
  if (['card', 'jazzcash', 'easypaisa'].includes(req.query.method)) filter.method = req.query.method;
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const q = req.query.q.trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ reference: new RegExp(q, 'i') }, { receiptNumber: new RegExp(q, 'i') }];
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
    notice: DEMO_NOTICE,
  });
}

module.exports = {
  getCommissionRules: getCommissionRulesHandler,
  getPaymentQuote,
  payForJob,
  getMyPayments,
  getPaymentById,
  getAllPayments,
  DEMO_NOTICE,
};
