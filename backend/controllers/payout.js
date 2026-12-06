// Module 6: worker withdrawals of earnings to a bank account or mobile wallet.
// Available balance = payouts received for paid jobs − withdrawals that are
// pending or completed. Every withdrawal is held for a security review and
// sent by an administrator from the company bank account within
// PROCESSING_HOURS; the admin then records the bank/wallet transfer reference.

const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const Payout = require('../models/Payout');
const safepay = require('../services/safepay');
const { generateReference } = require('../services/paymentGateway');
const { notifySafely, emitToUsers } = require('../services/realtime');

const MIN_WITHDRAWAL = Number(process.env.PAYOUT_MINIMUM) || 500;
const PROCESSING_HOURS = Number(process.env.PAYOUT_PROCESSING_HOURS) || 24;
const METHODS = {
  bank: 'Bank account',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
};
const BANKS = ['HBL', 'Meezan Bank', 'UBL', 'MCB', 'Allied Bank', 'Bank Alfalah', 'Bank Al Habib', 'Standard Chartered', 'Faysal Bank', 'Askari Bank', 'JS Bank', 'National Bank of Pakistan'];

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value);
const round2 = (n) => Math.round(n * 100) / 100;

// Withdrawals are live only when Safepay is configured for production.
function modeNow() {
  const config = safepay.getConfig();
  return config.environment === 'production' && safepay.isConfigured(config) ? 'live' : 'sandbox';
}

async function balanceFor(workerId) {
  const id = new mongoose.Types.ObjectId(String(workerId));
  const [earned] = await Payment.aggregate([
    { $match: { worker: id, status: 'succeeded' } },
    { $group: { _id: null, total: { $sum: '$workerPayout' } } },
  ]);
  const out = await Payout.aggregate([
    { $match: { worker: id, status: { $in: ['pending', 'completed'] } } },
    { $group: { _id: '$status', total: { $sum: '$amount' } } },
  ]);
  const pending = out.find((o) => o._id === 'pending')?.total || 0;
  const withdrawn = out.find((o) => o._id === 'completed')?.total || 0;
  const totalEarned = earned?.total || 0;
  return {
    currency: 'PKR',
    totalEarned: round2(totalEarned),
    withdrawn: round2(withdrawn),
    pending: round2(pending),
    available: round2(Math.max(0, totalEarned - withdrawn - pending)),
  };
}

function toPayout(p) {
  return {
    _id: p._id,
    amount: p.amount,
    currency: p.currency,
    method: p.method,
    methodLabel: METHODS[p.method] || p.method,
    bankName: p.bankName || null,
    accountTitle: p.accountTitle,
    accountLast4: p.accountLast4,
    destination: `${p.method === 'bank' ? (p.bankName || 'Bank') : METHODS[p.method]} ••${p.accountLast4}`,
    status: p.status,
    reference: p.reference,
    transferReference: p.transferReference || null,
    rejectionReason: p.rejectionReason || null,
    environment: p.environment,
    isSimulated: p.isSimulated,
    notice: p.isSimulated ? 'Sandbox withdrawal. No real money was transferred.' : null,
    expectedBy: p.status === 'pending' && p.createdAt
      ? new Date(new Date(p.createdAt).getTime() + PROCESSING_HOURS * 3600 * 1000)
      : null,
    processedAt: p.processedAt || null,
    createdAt: p.createdAt,
    worker: p.worker && p.worker.name ? { _id: p.worker._id, name: p.worker.name, phone: p.worker.phone } : undefined,
  };
}

// GET /payouts/mine  (worker)
async function getMyPayouts(req, res) {
  const [balance, payouts] = await Promise.all([
    balanceFor(req.user._id),
    Payout.find({ worker: req.user._id }).sort({ createdAt: -1 }).limit(100),
  ]);
  return res.json({
    balance,
    payouts: payouts.map(toPayout),
    minimum: MIN_WITHDRAWAL,
    methods: Object.entries(METHODS).map(([id, label]) => ({ id, label })),
    banks: BANKS,
    environment: modeNow(),
    processingHours: PROCESSING_HOURS,
  });
}

function validate(body) {
  const amount = Number(body.amount);
  const method = String(body.method || '');
  const accountTitle = String(body.accountTitle || '').trim();
  const raw = String(body.accountNumber || '').replace(/[\s-]/g, '').toUpperCase();
  if (!METHODS[method]) return { error: 'Choose a bank account, JazzCash or Easypaisa.' };
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Enter the amount to withdraw.' };
  if (round2(amount) !== amount) return { error: 'Use at most 2 decimal places.' };
  if (amount < MIN_WITHDRAWAL) return { error: `The minimum withdrawal is PKR ${MIN_WITHDRAWAL.toLocaleString('en-PK')}.` };
  if (accountTitle.length < 3 || accountTitle.length > 80) return { error: 'Enter the account holder name.' };
  let bankName;
  if (method === 'bank') {
    bankName = BANKS.includes(body.bankName) ? body.bankName : null;
    if (!bankName) return { error: 'Choose your bank.' };
    const iban = /^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(raw);
    if (!iban && !/^\d{8,20}$/.test(raw)) return { error: 'Enter a valid account number or IBAN (PK…, 24 characters).' };
  } else {
    let wallet = raw.replace(/^\+?92/, '0');
    if (/^3\d{9}$/.test(wallet)) wallet = `0${wallet}`;
    if (!/^03\d{9}$/.test(wallet)) return { error: 'Enter the wallet mobile number like 03001234567.' };
  }
  return { amount, method, accountTitle, bankName, last4: raw.slice(-4) };
}

// POST /payouts  (worker)  { amount, method, accountTitle, accountNumber, bankName? }
async function requestPayout(req, res) {
  const v = validate(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });

  const mode = modeNow();
  const simulated = mode !== 'live';
  const payout = await Payout.create({
    worker: req.user._id,
    amount: v.amount,
    method: v.method,
    bankName: v.bankName,
    accountTitle: v.accountTitle,
    accountLast4: v.last4,
    status: 'pending',
    reference: generateReference('WD'),
    environment: mode,
    isSimulated: simulated,
  });
  // Re-check the balance including this request, so two simultaneous requests
  // cannot withdraw more than was earned.
  const after = await balanceFor(req.user._id);
  if (after.totalEarned - after.withdrawn - after.pending < -0.001) {
    await Payout.deleteOne({ _id: payout._id });
    const before = await balanceFor(req.user._id);
    return res.status(400).json({
      error: `You can withdraw up to PKR ${before.available.toLocaleString('en-PK')}.`,
      balance: before,
    });
  }

  await notifySafely(req.user._id, {
    type: 'payout_requested',
    title: 'Withdrawal request received',
    message: `PKR ${v.amount.toLocaleString('en-PK')} to ${toPayout(payout).destination} will be reviewed and sent within ${PROCESSING_HOURS} hours.`,
    href: '/worker/earnings',
  });
  return res.status(201).json({
    payout: toPayout(payout),
    balance: await balanceFor(req.user._id),
    message: `Your withdrawal request was received. For security it is reviewed and sent within ${PROCESSING_HOURS} hours.`,
  });
}

// GET /payouts  (admin)  ?status=pending|completed|rejected
async function getAllPayouts(req, res) {
  const filter = {};
  if (['pending', 'completed', 'rejected'].includes(req.query.status)) filter.status = req.query.status;
  const payouts = await Payout.find(filter).sort({ createdAt: -1 }).limit(200).populate('worker', 'name phone');
  const totals = await Payout.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } }]);
  return res.json({ payouts: payouts.map(toPayout), totals, environment: modeNow() });
}

// PATCH /payouts/:payoutId  (admin)  { action: 'complete' | 'reject', transferReference?, reason? }
async function processPayout(req, res) {
  if (!isObjectId(req.params.payoutId)) return res.status(400).json({ error: 'Invalid withdrawal ID' });
  const action = req.body?.action;
  const update = { processedAt: new Date() };
  if (action === 'complete') {
    const ref = String(req.body.transferReference || '').trim();
    if (ref.length < 4 || ref.length > 60) return res.status(400).json({ error: 'Enter the bank or wallet transfer reference.' });
    Object.assign(update, { status: 'completed', transferReference: ref });
  } else if (action === 'reject') {
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5 || reason.length > 300) return res.status(400).json({ error: 'Give the worker a reason (at least 5 characters).' });
    Object.assign(update, { status: 'rejected', rejectionReason: reason });
  } else {
    return res.status(400).json({ error: 'Action must be complete or reject.' });
  }
  const payout = await Payout.findOneAndUpdate(
    { _id: req.params.payoutId, status: 'pending' },
    { $set: update },
    { new: true },
  ).populate('worker', 'name phone');
  if (!payout) return res.status(409).json({ error: 'This withdrawal is not pending.' });

  const done = payout.status === 'completed';
  await notifySafely(payout.worker._id, {
    type: done ? 'payout_completed' : 'payout_rejected',
    title: done ? 'Withdrawal sent' : 'Withdrawal not sent',
    message: done
      ? `PKR ${payout.amount.toLocaleString('en-PK')} was sent to ${toPayout(payout).destination} (ref ${payout.transferReference}).`
      : `Your PKR ${payout.amount.toLocaleString('en-PK')} withdrawal was returned to your balance: ${payout.rejectionReason}`,
    href: '/worker/earnings',
  });
  emitToUsers([payout.worker._id], 'payout:updated', { payoutId: String(payout._id), status: payout.status });
  return res.json({ payout: toPayout(payout) });
}

async function pendingPayoutCount() {
  return Payout.countDocuments({ status: 'pending' });
}

module.exports = { pendingPayoutCount, PROCESSING_HOURS, getMyPayouts, requestPayout, getAllPayouts, processPayout, balanceFor, MIN_WITHDRAWAL };
