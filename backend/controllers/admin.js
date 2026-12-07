const mongoose = require('mongoose');
const User = require('../models/User');
const Job = require('../models/Job');
const Dispute = require('../models/Dispute');
const Review = require('../models/Review');
const { emitToUser, createNotification, notifyAdmins } = require('../services/realtime');

function parseAnalyticsDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? null
    : parsed;
}

async function getAnalytics(req, res) {
  const { startDate, endDate } = req.query;
  if (Boolean(startDate) !== Boolean(endDate)) {
    return res.status(400).json({ error: 'Both startDate and endDate are required' });
  }

  let dateFilter;
  let dates = [];
  if (startDate && endDate) {
    const start = parseAnalyticsDate(startDate);
    const end = parseAnalyticsDate(endDate);
    if (!start || !end || start > end) {
      return res.status(400).json({ error: 'A valid date range is required' });
    }
    const endExclusive = new Date(end);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    if (endExclusive.getTime() - start.getTime() > 366 * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: 'Analytics date ranges cannot exceed 366 days' });
    }
    dateFilter = { $gte: start, $lt: endExclusive };
    for (let cursor = new Date(start); cursor < endExclusive; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
  }

  const userDateCriteria = dateFilter ? { createdAt: dateFilter } : {};
  const jobDateCriteria = dateFilter ? { createdAt: dateFilter } : {};
  const [
    totalUsers,
    totalWorkers,
    totalCustomers,
    totalJobs,
    activeJobs,
    completedJobs,
    pendingVerifications,
    openDisputes,
    userActivity,
    jobActivity,
    jobCategories,
  ] = await Promise.all([
    User.countDocuments({ ...userDateCriteria, role: { $in: ['customer', 'worker'] } }),
    User.countDocuments({ ...userDateCriteria, role: 'worker' }),
    User.countDocuments({ ...userDateCriteria, role: 'customer' }),
    Job.countDocuments(jobDateCriteria),
    Job.countDocuments({ ...jobDateCriteria, status: 'active' }),
    Job.countDocuments({ ...jobDateCriteria, status: 'completed' }),
    User.countDocuments({
      ...userDateCriteria,
      role: 'worker',
      cnicFront: { $exists: true, $ne: null },
      cnicVerified: false,
    }),
    Dispute.countDocuments({ ...(dateFilter ? { createdAt: dateFilter } : {}), status: 'open' }),
    dateFilter ? User.aggregate([
      { $match: { ...userDateCriteria, role: { $in: ['customer', 'worker'] } } },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
            role: '$role',
          },
          count: { $sum: 1 },
        },
      },
    ]) : [],
    dateFilter ? Job.aggregate([
      { $match: jobDateCriteria },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
            status: '$status',
          },
          count: { $sum: 1 },
        },
      },
    ]) : [],
    dateFilter ? Job.aggregate([
      { $match: jobDateCriteria },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
    ]) : [],
  ]);

  const usersByDate = new Map(dates.map((date) => [date, 0]));
  const jobsByDate = new Map(dates.map((date) => [date, 0]));
  const categoriesTotal = jobCategories.reduce((sum, item) => sum + item.count, 0);
  for (const item of userActivity) {
    usersByDate.set(item._id.date, (usersByDate.get(item._id.date) || 0) + item.count);
  }
  for (const item of jobActivity) {
    jobsByDate.set(item._id.date, (jobsByDate.get(item._id.date) || 0) + item.count);
  }

  return res.json({
    users: { total: totalUsers, workers: totalWorkers, customers: totalCustomers },
    jobs: { total: totalJobs, active: activeJobs, completed: completedJobs },
    pendingVerifications,
    openDisputes,
    pendingPayouts: await require('./payout').pendingPayoutCount(),
    dateRange: startDate && endDate ? { startDate, endDate } : null,
    trend: dates.map((date) => ({
      date,
      users: usersByDate.get(date) || 0,
      jobs: jobsByDate.get(date) || 0,
    })),
    categories: jobCategories.map((item) => ({
      name: item._id || 'Uncategorized',
      count: item.count,
      percentage: categoriesTotal ? Math.round((item.count / categoriesTotal) * 100) : 0,
    })),
  });
}

async function getUsers(req, res) {
  const { role, status, q, search, page = 1, limit = 10 } = req.query;
  const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));
  const filter = {};
  if (role && ['customer', 'worker', 'admin'].includes(role)) filter.role = role;
  if (status === 'active') filter.isActive = true;
  if (status === 'inactive') filter.isActive = false;
  if (status === 'approved') {
    filter.$and = [{
      $or: [
      { role: 'worker', cnicVerified: true },
      { role: 'customer', isVerified: true },
      ],
    }];
  }
  if (status === 'rejected') filter.cnicRejectionReason = { $exists: true, $ne: '' };
  if (status === 'pending') {
    filter.role = 'worker';
    filter.cnicVerified = false;
    filter.cnicRejectionReason = { $exists: false };
  }
  const searchTerm = String(search || q || '').trim().slice(0, 100);
  if (searchTerm) {
    const searchClause = {
      $or: [
    { name: { $regex: searchTerm, $options: 'i' } },
    { phone: { $regex: searchTerm, $options: 'i' } },
    { email: { $regex: searchTerm, $options: 'i' } },
      ],
    };
    filter.$and = [...(filter.$and || []), searchClause];
  }

  const users = await User.find(filter)
    .select('-password -otp -otpExpiry')
    .skip((currentPage - 1) * pageSize)
    .limit(pageSize)
    .sort({ createdAt: -1 });

  const total = await User.countDocuments(filter);

  return res.json({ users, total, page: currentPage, totalPages: Math.ceil(total / pageSize) });
}

async function updateUserStatus(req, res) {
  const { isActive, status } = req.body;
  const nextIsActive = typeof isActive === 'boolean'
    ? isActive
    : status === 'active'
      ? true
      : status === 'suspended' || status === 'inactive'
        ? false
        : undefined;
  if (nextIsActive === undefined) {
    return res.status(400).json({ error: 'isActive or a valid status is required' });
  }
  const user = await User.findByIdAndUpdate(
    req.params.userId,
    { isActive: nextIsActive },
    { new: true, select: '-password -otp -otpExpiry' }
  );
  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json({ message: `User ${nextIsActive ? 'activated' : 'deactivated'}`, user });
}

async function getAllJobs(req, res) {
  const { status, category, page = 1, limit = 10 } = req.query;
  const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));
  const filter = {};
  if (['open', 'active', 'completed', 'cancelled'].includes(status)) filter.status = status;
  if (typeof category === 'string' && category.trim()) filter.category = category.trim();
  if (typeof req.query.city === 'string' && req.query.city.trim()) filter['location.city'] = req.query.city.trim();
  if (['paid', 'unpaid'].includes(req.query.paymentStatus)) filter.paymentStatus = req.query.paymentStatus;
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const term = req.query.q.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ title: new RegExp(term, 'i') }, { description: new RegExp(term, 'i') }];
  }

  const [jobs, total, statusRows] = await Promise.all([
    Job.find(filter)
      .populate('customer', 'name phone')
      .populate('assignedWorker', 'name phone')
      .sort({ createdAt: -1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize),
    Job.countDocuments(filter),
    // Platform-wide counts, independent of the current filter, for the summary cards.
    Job.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const statusCounts = { open: 0, active: 0, completed: 0, cancelled: 0 };
  statusRows.forEach((row) => { if (row._id in statusCounts) statusCounts[row._id] = row.count; });

  return res.json({ jobs, total, page: currentPage, totalPages: Math.ceil(total / pageSize), statusCounts });
}

async function getPendingVerifications(req, res) {
  const rows = await User.find({
    role: 'worker',
    cnicFront: { $exists: true, $ne: null },
    cnicVerified: false,
    cnicRejectionReason: { $exists: false },
  }).select('name phone email city profilePicture serviceCategory cnicFront cnicBack createdAt updatedAt cnicSubmittedAt cnicRejectionReason');

  // Newest submissions first. Older records have no cnicSubmittedAt, so the
  // last profile update stands in for it.
  const workers = rows.map((row) => {
    const worker = row.toObject ? row.toObject() : { ...row };
    worker.submittedAt = worker.cnicSubmittedAt || worker.updatedAt || worker.createdAt;
    return worker;
  });
  workers.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));

  return res.json({ verifications: workers, workers });
}

async function approveVerification(req, res) {
  // Use findOneAndUpdate (not findByIdAndUpdate) so the `role: 'worker'` guard
  // is actually part of the filter. findByIdAndUpdate treats its first argument
  // as an id, silently dropping the role condition and letting an admin verify
  // a non-worker account.
  const user = await User.findOneAndUpdate(
    { _id: req.params.userId, role: 'worker' },
    { cnicVerified: true, $unset: { cnicRejectionReason: 1 } },
    { new: true, select: '-password -otp -otpExpiry' }
  );
  if (!user) return res.status(404).json({ error: 'Worker not found' });
  emitToUser(user._id, 'worker:verification', {
    status: 'approved',
    message: 'Your worker verification has been approved. You can now submit bids.',
  });
  await createNotification(user._id, {
    type: 'worker_verification',
    title: 'Verification approved',
    message: 'Your worker verification was approved. You can now submit bids.',
  });
  return res.json({ message: 'Worker CNIC verified', user });
}

async function rejectVerification(req, res) {
  const reason = String(req.body.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'A rejection reason is required' });
  // findOneAndUpdate keeps the `role: 'worker'` guard in the filter — see
  // approveVerification for why findByIdAndUpdate would ignore it.
  const user = await User.findOneAndUpdate(
    { _id: req.params.userId, role: 'worker' },
    { cnicVerified: false, cnicRejectionReason: reason },
    { new: true, select: '-password -otp -otpExpiry' }
  );
  if (!user) return res.status(404).json({ error: 'Worker not found' });
  emitToUser(user._id, 'worker:verification', {
    status: 'rejected',
    reason,
    message: `Your worker verification needs changes: ${reason}`,
  });
  await createNotification(user._id, {
    type: 'worker_verification',
    title: 'Verification needs changes',
    message: reason,
  });
  return res.json({ message: 'Verification rejected', user });
}

async function getDisputes(req, res) {
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const filter = {};
  if (['open', 'under-review', 'resolved', 'dismissed'].includes(req.query.status)) filter.status = req.query.status;

  const disputes = await Dispute.find(filter)
    .populate('job', 'title status')
    .populate('raisedBy', 'name role')
    .populate('against', 'name role')
    .populate('resolvedBy', 'name')
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  const total = await Dispute.countDocuments(filter);

  return res.json({ disputes, total, page, totalPages: Math.ceil(total / limit) });
}

const DISPUTE_DECISIONS = ['under-review', 'resolved', 'dismissed'];

async function resolveDispute(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.disputeId)) {
    return res.status(400).json({ error: 'Invalid dispute ID' });
  }
  const { resolution, status = 'resolved' } = req.body || {};
  if (!DISPUTE_DECISIONS.includes(status)) {
    return res.status(400).json({ error: 'Status must be under-review, resolved or dismissed' });
  }
  const cleanResolution = typeof resolution === 'string' ? resolution.trim() : '';
  if (status !== 'under-review' && cleanResolution.length < 3) {
    return res.status(400).json({ error: 'Write a resolution note for both parties' });
  }
  if (cleanResolution.length > 2000) {
    return res.status(400).json({ error: 'Resolution must be 2,000 characters or fewer' });
  }

  const updates = { status, resolvedBy: req.user._id };
  if (cleanResolution) updates.resolution = cleanResolution;
  const dispute = await Dispute.findByIdAndUpdate(req.params.disputeId, updates, { new: true, runValidators: true })
    .populate('job', 'title').populate('raisedBy', 'name role').populate('against', 'name role');

  if (!dispute) return res.status(404).json({ error: 'Dispute not found' });

  const label = { 'under-review': 'is under review', resolved: 'was resolved', dismissed: 'was dismissed' }[status];
  await Promise.all([dispute.raisedBy, dispute.against].filter(Boolean).map((party) => createNotification(party._id, {
    type: 'dispute_update',
    title: 'Dispute update',
    message: `The dispute on "${dispute.job?.title || 'your job'}" ${label}.${cleanResolution ? ` Note: ${cleanResolution.slice(0, 160)}` : ''}`,
    href: party.role === 'worker' ? '/worker/dashboard' : `/customer/job/${dispute.job?._id}`,
  }).catch(() => null)));

  return res.json({ message: 'Dispute updated', dispute });
}

async function createDispute(req, res) {
  const { jobId, reason, description } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(jobId)) return res.status(400).json({ error: 'Invalid job ID' });
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  const cleanDescription = typeof description === 'string' ? description.trim() : '';
  if (cleanReason.length < 3 || cleanReason.length > 200) {
    return res.status(400).json({ error: 'A reason between 3 and 200 characters is required' });
  }
  if (cleanDescription.length > 2000) {
    return res.status(400).json({ error: 'Description must be 2,000 characters or fewer' });
  }

  const job = await Job.findById(jobId).select('title customer assignedWorker');
  if (!job) return res.status(404).json({ error: 'Job not found' });

  // Only the two parties to a hired job can raise a dispute, and it is always
  // raised against the other party.
  const userId = String(req.user._id);
  const isCustomer = String(job.customer) === userId;
  const isWorker = job.assignedWorker && String(job.assignedWorker) === userId;
  if (!job.assignedWorker || (!isCustomer && !isWorker)) {
    return res.status(403).json({ error: 'Only the customer and hired worker can raise a dispute on this job' });
  }

  const alreadyOpen = await Dispute.exists({
    job: job._id,
    raisedBy: req.user._id,
    status: { $in: ['open', 'under-review'] },
  });
  if (alreadyOpen) {
    return res.status(409).json({ error: 'You already have an open dispute on this job' });
  }

  const dispute = await Dispute.create({
    job: job._id,
    raisedBy: req.user._id,
    against: isCustomer ? job.assignedWorker : job.customer,
    reason: cleanReason,
    description: cleanDescription,
  });

  const againstId = isCustomer ? job.assignedWorker : job.customer;
  await createNotification(againstId, {
    type: 'dispute_raised',
    title: 'A dispute was raised',
    message: `A dispute was raised on "${job.title}": ${cleanReason}. An administrator will review it.`,
    href: isCustomer ? '/worker/dashboard' : `/customer/job/${job._id}`,
  }).catch(() => null);

  // Administrators resolve disputes (Module 8, FE-4), so flag every new one for review.
  await notifyAdmins({
    type: 'dispute_raised',
    title: 'New dispute to review',
    message: `A dispute was raised on "${job.title}": ${cleanReason}.`,
    href: '/admin/disputes',
  });

  return res.status(201).json({ message: 'Dispute raised successfully', dispute });
}

module.exports = {
  getAnalytics,
  getUsers,
  updateUserStatus,
  getAllJobs,
  getPendingVerifications,
  approveVerification,
  rejectVerification,
  getDisputes,
  resolveDispute,
  createDispute,
};
