const mongoose = require('mongoose');
const Job = require('../models/Job');
const Review = require('../models/Review');
const { validateJobInput, buildPricingEstimate } = require('../services/jobs');
const { emitToUsers, notifySafely } = require('../services/realtime');

const PUBLIC_JOB_FIELDS = 'title description category budgetRange urgency location status images totalBids createdAt';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toPublicJob(job) {
  return {
    _id: job._id,
    title: job.title,
    description: job.description,
    category: job.category,
    budgetRange: job.budgetRange,
    urgency: job.urgency,
    location: job.location,
    status: job.status,
    images: job.images || [],
    totalBids: job.totalBids || 0,
    createdAt: job.createdAt,
  };
}

async function getPublicJobs(req, res) {
  const { q, category, city, urgency, page = 1, limit = 12 } = req.query;
  const pageNumber = Math.max(Number.parseInt(page, 10) || 1, 1);
  const pageSize = Math.min(Math.max(Number.parseInt(limit, 10) || 12, 1), 50);
  const filter = {};
  const searchConditions = [];
  const publicStatuses = ['open', 'active', 'completed', 'cancelled'];

  if (typeof req.query.status === 'string' && publicStatuses.includes(req.query.status)) {
    filter.status = req.query.status;
  }

  if (typeof category === 'string' && category.trim()) {
    filter.category = new RegExp(`^${escapeRegExp(category.trim().slice(0, 100))}$`, 'i');
  }
  if (typeof city === 'string' && city.trim()) {
    const locationSearch = new RegExp(escapeRegExp(city.trim().slice(0, 100)), 'i');
    searchConditions.push({
      $or: [{ 'location.city': locationSearch }, { 'location.area': locationSearch }],
    });
  }
  if (typeof urgency === 'string' && urgency.trim()) {
    const urgencyValue = urgency.trim().slice(0, 80);
    const urgencyAliases = {
      emergency: /^emergency$/i,
      today: /^today$/i,
      scheduled: /^scheduled$/i,
      flexible: /^flexible$/i,
    };
    filter.urgency = urgencyAliases[urgencyValue.toLowerCase()]
      || new RegExp(`^${escapeRegExp(urgencyValue)}$`, 'i');
  }
  if (typeof q === 'string' && q.trim()) {
    const search = new RegExp(escapeRegExp(q.trim().slice(0, 100)), 'i');
    searchConditions.push({
      $or: [{ title: search }, { description: search }, { category: search }],
    });
  }
  if (searchConditions.length) filter.$and = searchConditions;

  const [jobs, total] = await Promise.all([
    Job.find(filter)
      .select(PUBLIC_JOB_FIELDS)
      .sort({ createdAt: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Job.countDocuments(filter),
  ]);

  return res.json({
    jobs: jobs.map(toPublicJob),
    total,
    page: pageNumber,
    totalPages: Math.ceil(total / pageSize),
  });
}

async function getPublicJobById(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.jobId)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }
  const job = await Job.findById(req.params.jobId)
    .select(PUBLIC_JOB_FIELDS)
    .lean();
  if (!job) return res.status(404).json({ error: 'Job not found' });
  return res.json({ job: toPublicJob(job) });
}

async function createJob(req, res) {
  const { title, description, category, budgetRange, urgency, city, area } = req.body;
  const validationError = validateJobInput(req.body);
  if (validationError) return res.status(400).json({ error: validationError });

  const images = req.files ? req.files.map(f => f.path) : [];
  const pricingEstimate = await buildPricingEstimate({
    title: title.trim(),
    description: description.trim(),
    category: category.trim(),
    city: city.trim(),
    area: area.trim(),
    urgency: urgency.trim(),
    quantity: req.body.quantity,
  });

  const job = await Job.create({
    title: title.trim(),
    description: description.trim(),
    category: category.trim(),
    budgetRange: budgetRange.trim(),
    urgency: urgency.trim(),
    location: { city: city.trim(), area: area.trim() },
    customer: req.user._id,
    images,
    pricingEstimate,
  });

  return res.status(201).json({ message: 'Job posted successfully', job });
}

async function getJobs(req, res) {
  const { status, category, city, q, page = 1, limit = 10 } = req.query;
  const pageNumber = Math.max(Number.parseInt(page, 10) || 1, 1);
  const pageSize = Math.min(Math.max(Number.parseInt(limit, 10) || 10, 1), 50);
  const filter = {};

  if (req.user.role === 'customer') {
    filter.customer = req.user._id;
    if (status) filter.status = status;
  } else if (req.user.role === 'worker') {
    filter.status = 'open';
  }

  if (category) filter.category = category;
  if (city) filter['location.city'] = city;
  if (q) filter.title = { $regex: q, $options: 'i' };

  const jobs = await Job.find(filter)
    .select(req.user.role === 'worker' ? '-pricingEstimate' : '')
    .populate('customer', 'name profilePicture city')
    .populate('assignedWorker', 'name profilePicture rating')
    .skip((pageNumber - 1) * pageSize)
    .limit(pageSize)
    .sort({ createdAt: -1 });

  const total = await Job.countDocuments(filter);

  return res.json({ jobs, total, page: pageNumber, totalPages: Math.ceil(total / pageSize) });
}

async function getJobById(req, res) {
  const job = await Job.findById(req.params.jobId)
    .populate('customer', 'name profilePicture city phone')
    .populate('assignedWorker', 'name profilePicture rating completedJobs')
    .populate('acceptedBid')
    .lean();

  if (!job) return res.status(404).json({ error: 'Job not found' });
  const userId = String(req.user._id);
  const isOwner = String(job.customer._id || job.customer) === userId;
  const isAssignedWorker = job.assignedWorker && String(job.assignedWorker._id || job.assignedWorker) === userId;
  if (req.user.role !== 'admin' && !isOwner && !isAssignedWorker && !(req.user.role === 'worker' && job.status === 'open')) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (!isOwner && req.user.role !== 'admin') delete job.pricingEstimate;
  if (job.status === 'completed') {
    job.review = await Review.findOne({ job: job._id, customer: job.customer._id || job.customer })
      .populate('worker', 'name profilePicture')
      .lean();
  }

  return res.json({ job });
}

async function updateJob(req, res) {
  const job = await Job.findById(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.customer.toString() !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (job.status !== 'open') {
    return res.status(400).json({ error: 'Only open jobs can be edited' });
  }

  const { title, description, category, budgetRange, urgency, city, area } = req.body;
  const validationError = validateJobInput({
    title: title ?? job.title,
    description: description ?? job.description,
    category: category ?? job.category,
    budgetRange: budgetRange ?? job.budgetRange,
    urgency: urgency ?? job.urgency,
    city: city ?? job.location.city,
    area: area ?? job.location.area,
  });
  if (validationError) return res.status(400).json({ error: validationError });

  const updates = {};
  if (title !== undefined) updates.title = title.trim();
  if (description !== undefined) updates.description = description.trim();
  if (category !== undefined) updates.category = category.trim();
  if (budgetRange !== undefined) updates.budgetRange = budgetRange.trim();
  if (urgency !== undefined) updates.urgency = urgency.trim();
  if (city !== undefined || area !== undefined) {
    updates.location = {
      city: city !== undefined ? city.trim() : job.location.city,
      area: area !== undefined ? area.trim() : job.location.area,
    };
  }

  const pricingFields = ['title', 'description', 'category', 'urgency', 'city', 'quantity'];
  if (pricingFields.some((field) => req.body[field] !== undefined)) {
    const estimate = await buildPricingEstimate({
      title: updates.title ?? job.title,
      description: updates.description ?? job.description,
      category: updates.category ?? job.category,
      city: updates.location?.city ?? job.location.city,
      area: updates.location?.area ?? job.location.area,
      urgency: updates.urgency ?? job.urgency,
      quantity: req.body.quantity ?? job.pricingEstimate?.quantity,
    });
    if (estimate) updates.pricingEstimate = estimate;
  }

  const updatedJob = await Job.findByIdAndUpdate(req.params.jobId, updates, { new: true });
  return res.json({ message: 'Job updated', job: updatedJob });
}

async function deleteJob(req, res) {
  const job = await Job.findById(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.customer.toString() !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (job.status !== 'open') {
    return res.status(400).json({ error: 'Only open jobs can be edited' });
  }

  // Delete images from Cloudinary
  if (job.images && job.images.length > 0) {
    const { deleteFromCloudinary } = require('../middlewares/upload');
    for (const imgUrl of job.images) {
      await deleteFromCloudinary(imgUrl);
    }
  }

  await Job.findByIdAndDelete(req.params.jobId);
  return res.json({ message: 'Job deleted' });
}

async function markJobComplete(req, res) {
  const job = await Job.findById(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.customer.toString() !== String(req.user._id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (job.status !== 'active') {
    return res.status(400).json({ error: 'Only active jobs can be marked complete' });
  }

  // Guard the transition atomically so concurrent completion requests cannot both succeed.
  const completedJob = await Job.findOneAndUpdate(
    { _id: req.params.jobId, customer: req.user._id, status: 'active' },
    { $set: { status: 'completed' } },
    { new: true }
  );
  if (!completedJob) {
    return res.status(400).json({ error: 'Only active jobs can be marked complete' });
  }
  emitToUsers([job.customer, job.assignedWorker], 'job:status', {
    jobId: String(job._id),
    status: completedJob.status,
    job: completedJob,
  });
  await notifySafely(job.assignedWorker, {
    type: 'job_completed',
    title: 'Job completed',
    message: `The customer marked "${job.title}" as completed.`,
    href: `/jobs/${job._id}`,
  });

  return res.json({ message: 'Job marked as completed', job: completedJob });
}

const PROGRESS_MESSAGES = {
  on_the_way: ['Worker is on the way', 'is on the way for'],
  arrived: ['Worker has arrived', 'has arrived for'],
  started: ['Work has started', 'started working on'],
  work_done: ['Work finished', 'marked the work as done on'],
};

// PATCH /jobs/:jobId/progress { step, note? }  (assigned worker only)
// Steps only move forward; the customer still confirms completion.
async function updateJobProgress(req, res) {
  const { step } = req.body || {};
  const steps = Job.PROGRESS_STEPS;
  if (!steps.includes(step)) {
    return res.status(400).json({ error: `step must be one of: ${steps.join(', ')}` });
  }
  const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
  const job = await Job.findById(req.params.jobId).select('title status customer assignedWorker progress');
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (String(job.assignedWorker) !== String(req.user._id)) {
    return res.status(403).json({ error: 'Only the hired worker can update progress' });
  }
  if (job.status !== 'active') {
    return res.status(400).json({ error: 'Progress can only be updated on an active job' });
  }
  const current = steps.indexOf(job.progress);
  if (steps.indexOf(step) <= current) {
    return res.status(409).json({ error: 'This step is already done', progress: job.progress });
  }

  // Atomic guard so two quick taps cannot both apply.
  const allowedPrevious = [undefined, null, 'hired', ...steps.slice(0, steps.indexOf(step))];
  const updated = await Job.findOneAndUpdate(
    { _id: job._id, status: 'active', progress: { $in: allowedPrevious } },
    {
      $set: { progress: step },
      $push: { progressHistory: { step, ...(note && { note }), at: new Date() } },
    },
    { new: true },
  ).select('title status progress progressHistory customer assignedWorker');
  if (!updated) return res.status(409).json({ error: 'Progress was already updated' });

  const payload = {
    jobId: String(job._id),
    progress: updated.progress,
    progressHistory: updated.progressHistory,
  };
  emitToUsers([job.customer, job.assignedWorker], 'job:progress', payload);
  const [title, verb] = PROGRESS_MESSAGES[step];
  await notifySafely(job.customer, {
    type: 'job_progress',
    title,
    message: `${req.user.name || 'Your worker'} ${verb} "${job.title}".${step === 'work_done' ? ' Please check the work and mark the job complete.' : ''}${note ? ` Note: ${note}` : ''}`,
    href: `/customer/job/${job._id}`,
  });

  return res.json({ message: 'Progress updated', ...payload });
}

module.exports = {
  createJob,
  getJobs,
  getPublicJobs,
  getPublicJobById,
  getJobById,
  updateJob,
  deleteJob,
  markJobComplete,
  updateJobProgress,
};
