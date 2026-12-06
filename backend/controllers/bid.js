const Bid = require('../models/Bid');
const Job = require('../models/Job');
const User = require('../models/User');
const mongoose = require('mongoose');
const { emitToUser, emitToUsers, notifySafely } = require('../services/realtime');

// The negotiation anchor shown to both sides. Prefers the Pricing Advisor
// estimate stored on the job (Module 10); falls back to the customer's budget.
function fairBand(job) {
  const estimate = job.pricingEstimate;
  if (estimate && estimate.max > 0) {
    return { min: Math.round(estimate.min), max: Math.round(estimate.max), source: 'ai' };
  }
  const numbers = String(job.budgetRange || '').match(/[\d,]+/g);
  if (numbers && numbers.length >= 2) {
    const min = Number(numbers[0].replace(/,/g, ''));
    const max = Number(numbers[1].replace(/,/g, ''));
    if (min > 0 && max >= min) return { min, max, source: 'budget' };
  }
  return null;
}

function formatPkr(amount) {
  return `Rs ${Number(amount || 0).toLocaleString('en-US')}`;
}

function bandText(band) {
  return band ? ` Fair range: ${formatPkr(band.min)}–${formatPkr(band.max)}.` : '';
}

function validateCounterAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'Counter amount must be greater than zero';
  if (value > 100_000_000) return 'Counter amount is unrealistically high';
  return null;
}

function validateBidInput({ amount, proposal, estimatedDays }) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return 'Bid amount must be greater than zero';
  }
  if (typeof proposal !== 'string' || proposal.trim().length < 10 || proposal.trim().length > 3000) {
    return 'Proposal must be between 10 and 3,000 characters';
  }
  if (estimatedDays !== undefined && estimatedDays !== '') {
    const days = Number(estimatedDays);
    if (!Number.isInteger(days) || days <= 0 || days > 365) {
      return 'Estimated days must be a whole number from 1 to 365';
    }
  }
  return null;
}

async function submitBid(req, res) {
  const { jobId, amount, proposal, estimatedDays } = req.body;
  const validationError = validateBidInput({ amount, proposal, estimatedDays });
  if (validationError) return res.status(400).json({ error: validationError });

  const worker = await User.findById(req.user._id).select('role isActive isVerified cnicVerified');
  if (!worker || worker.role !== 'worker' || !worker.isActive || !worker.isVerified || !worker.cnicVerified) {
    return res.status(403).json({ error: 'Only active, platform-verified workers can submit bids' });
  }

  const job = await Job.findById(jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'open') return res.status(400).json({ error: 'Job is not accepting bids' });
  if (job.customer.toString() === String(req.user._id)) {
    return res.status(400).json({ error: 'You cannot bid on your own job' });
  }

  const existingBid = await Bid.findOne({ job: jobId, worker: req.user._id });
  if (existingBid) return res.status(400).json({ error: 'You have already bid on this job' });

  let bid;
  try {
    bid = await Bid.create({
      job: jobId,
      worker: req.user._id,
      amount: Number(amount),
      proposal: proposal.trim(),
      estimatedDays: estimatedDays ? Number(estimatedDays) : undefined,
      negotiatedAmount: Number(amount),
      negotiations: [{ by: 'worker', amount: Number(amount) }],
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(400).json({ error: 'You have already bid on this job' });
    }
    throw error;
  }

  await Job.findByIdAndUpdate(jobId, { $inc: { totalBids: 1 } });
  await bid.populate('worker', 'name profilePicture rating completedJobs serviceCategory city');
  emitToUser(job.customer, 'bid:created', {
    jobId: String(jobId),
    bid,
    totalBids: (job.totalBids || 0) + 1,
  });
  await notifySafely(job.customer, {
    type: 'bid_received',
    title: 'New bid received',
    message: `A worker submitted a proposal for "${job.title}".`,
    href: `/customer/job/${jobId}`,
  });

  return res.status(201).json({ message: 'Bid submitted successfully', bid });
}

async function getJobBids(req, res) {
  const job = await Job.findById(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  if (job.customer.toString() !== String(req.user._id) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const bids = await Bid.find({ job: req.params.jobId })
    .populate('worker', 'name profilePicture rating completedJobs serviceCategory city')
    .sort({ createdAt: -1 });

  // The negotiation anchor shown next to every bid.
  return res.json({ bids, fairBand: fairBand(job) });
}

async function getMyBids(req, res) {
  const bids = await Bid.find({ worker: req.user._id })
    .populate('job', 'title status location budgetRange urgency customer totalBids paymentStatus pricingEstimate')
    .sort({ createdAt: -1 });

  return res.json({ bids });
}

// Atomically assigns an open job to a bid at the agreed amount, rejects the
// other bids, and notifies everyone. Shared by customer-accept and
// worker-accept-of-a-counter so the negotiated price is always honoured.
async function finalizeHire(bid, agreedAmount) {
  const transactionSupported = ['ReplicaSetWithPrimary', 'Sharded'].includes(
    mongoose.connection.client?.topology?.description?.type
  );
  let notSelected = [];

  const otherBids = { job: bid.job._id, _id: { $ne: bid._id } };
  const apply = async (session) => {
    // The atomic open->active guard permits only one bid to claim the job.
    const assignedJob = await Job.findOneAndUpdate(
      { _id: bid.job._id, customer: bid.job.customer, status: 'open' },
      { $set: { status: 'active', assignedWorker: bid.worker, acceptedBid: bid._id } },
      session ? { new: true, session } : { new: true },
    );
    if (!assignedJob) throw new Error('JOB_NOT_OPEN_FOR_BID_ACCEPTANCE');
    bid.status = 'accepted';
    bid.amount = agreedAmount;
    bid.negotiatedAmount = agreedAmount;
    await (session ? bid.save({ session }) : bid.save());
    const findQuery = Bid.find(otherBids).select('worker');
    notSelected = await (session ? findQuery.session(session) : findQuery);
    await (session
      ? Bid.updateMany(otherBids, { $set: { status: 'rejected' } }, { session })
      : Bid.updateMany(otherBids, { $set: { status: 'rejected' } }));
  };

  if (transactionSupported) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(() => apply(session));
    } finally {
      await session.endSession();
    }
  } else {
    await apply(null);
  }

  emitToUsers([bid.job.customer, bid.worker], 'bid:decision', {
    bidId: String(bid._id), jobId: String(bid.job._id), status: 'accepted',
  });
  emitToUsers([bid.job.customer, bid.worker], 'job:status', {
    jobId: String(bid.job._id), status: 'active', assignedWorker: String(bid.worker),
  });
  await notifySafely(bid.worker, {
    type: 'bid_accepted',
    title: 'Your bid was accepted',
    message: `Your proposal for "${bid.job.title}" was accepted at ${formatPkr(agreedAmount)}.`,
    href: `/jobs/${bid.job._id}`,
  });
  await Promise.all(notSelected.map((otherBid) => notifySafely(otherBid.worker, {
    type: 'bid_not_selected',
    title: 'Bid not selected',
    message: `Another proposal was selected for "${bid.job.title}".`,
    href: `/jobs/${bid.job._id}`,
  })));
}

async function acceptBid(req, res) {
  const bid = await Bid.findById(req.params.bidId).populate('job');
  if (!bid) return res.status(404).json({ error: 'Bid not found' });
  if (bid.job.customer.toString() !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (bid.job.status !== 'open') {
    return res.status(400).json({ error: 'Job is not open for bid acceptance' });
  }
  // A customer may accept the worker's original bid or the worker's
  // counter-offer, but not a counter they themselves just sent (the worker
  // must respond to that).
  const acceptable = bid.status === 'pending'
    || (bid.status === 'countered' && bid.counterBy === 'worker');
  if (!acceptable) {
    return res.status(400).json({ error: 'This bid cannot be accepted right now' });
  }

  try {
    await finalizeHire(bid, bid.negotiatedAmount ?? bid.amount);
  } catch (error) {
    if (error.message === 'JOB_NOT_OPEN_FOR_BID_ACCEPTANCE') {
      return res.status(400).json({ error: 'Job is not open for bid acceptance' });
    }
    throw error;
  }
  return res.json({ message: 'Bid accepted', bid });
}

// A worker or customer proposes a different price on an open bid (inDrive-style).
async function counterBid(req, res) {
  const amountError = validateCounterAmount(req.body?.amount);
  if (amountError) return res.status(400).json({ error: amountError });
  const amount = Number(req.body.amount);
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';

  const bid = await Bid.findById(req.params.bidId)
    .populate('job', 'title customer status budgetRange pricingEstimate');
  if (!bid) return res.status(404).json({ error: 'Bid not found' });
  const job = bid.job;
  if (!job || job.status !== 'open') {
    return res.status(400).json({ error: 'This job is no longer open for negotiation' });
  }
  const isCustomer = req.user.role === 'customer' && String(job.customer) === String(req.user._id);
  const isWorker = req.user.role === 'worker' && String(bid.worker) === String(req.user._id);
  if (!isCustomer && !isWorker) return res.status(403).json({ error: 'Forbidden' });
  if (!['pending', 'countered'].includes(bid.status)) {
    return res.status(400).json({ error: 'This bid is no longer open for negotiation' });
  }

  const role = isCustomer ? 'customer' : 'worker';
  // You can only counter the OTHER party's latest offer, never your own.
  const lastBy = bid.counterBy || 'worker';
  if (lastBy === role) {
    return res.status(409).json({ error: 'Waiting for the other party to respond to your last offer' });
  }

  bid.negotiatedAmount = amount;
  bid.counterBy = role;
  bid.status = 'countered';
  bid.negotiations.push({ by: role, amount, note });
  await bid.save();

  const band = fairBand(job);
  const recipient = isCustomer ? bid.worker : job.customer;
  emitToUser(recipient, 'bid:countered', {
    bidId: String(bid._id), jobId: String(job._id), amount, by: role,
  });
  await notifySafely(recipient, {
    type: 'bid_countered',
    title: isCustomer ? 'Customer counter-offer' : 'Worker counter-offer',
    message: `${isCustomer ? 'The customer' : 'The worker'} proposed ${formatPkr(amount)} for "${job.title}".${bandText(band)}`,
    href: isCustomer ? '/worker/dashboard' : `/customer/job/${job._id}`,
  });

  return res.json({ message: 'Counter-offer sent', bid, fairBand: band });
}

// A worker accepts the customer's counter-offer, closing the deal at that price.
async function acceptCounter(req, res) {
  const bid = await Bid.findById(req.params.bidId).populate('job');
  if (!bid) return res.status(404).json({ error: 'Bid not found' });
  if (String(bid.worker) !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (bid.job.status !== 'open') {
    return res.status(400).json({ error: 'Job is not open for bid acceptance' });
  }
  if (!(bid.status === 'countered' && bid.counterBy === 'customer')) {
    return res.status(400).json({ error: 'There is no customer counter-offer to accept' });
  }

  try {
    await finalizeHire(bid, bid.negotiatedAmount);
  } catch (error) {
    if (error.message === 'JOB_NOT_OPEN_FOR_BID_ACCEPTANCE') {
      return res.status(400).json({ error: 'Job is not open for bid acceptance' });
    }
    throw error;
  }
  await notifySafely(bid.job.customer, {
    type: 'bid_accepted',
    title: 'Your offer was accepted',
    message: `The worker accepted your ${formatPkr(bid.negotiatedAmount)} offer for "${bid.job.title}". The job is now assigned.`,
    href: `/customer/job/${bid.job._id}`,
  });
  return res.json({ message: 'Counter-offer accepted', bid });
}

async function rejectBid(req, res) {
  const bid = await Bid.findById(req.params.bidId).populate('job');
  if (!bid) return res.status(404).json({ error: 'Bid not found' });
  if (bid.job.customer.toString() !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (bid.status !== 'pending') {
    return res.status(400).json({ error: 'Only pending bids can be rejected' });
  }

  bid.status = 'rejected';
  await bid.save();
  emitToUser(bid.worker, 'bid:decision', {
    bidId: String(bid._id),
    jobId: String(bid.job._id),
    status: 'rejected',
  });

  return res.json({ message: 'Bid rejected', bid });
}

module.exports = { submitBid, getJobBids, getMyBids, acceptBid, rejectBid, counterBid, acceptCounter };
