// Job rules shared by the REST job endpoints and the Module 11 assistant, so a
// request confirmed in the assistant obeys exactly the same validation and
// ownership checks as one submitted from the web or Flutter forms.

const mongoose = require('mongoose');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const { estimatePrice } = require('./pricing');

class JobRuleError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'JobRuleError';
    this.status = status;
  }
}

function validateJobInput({ title, description, category, budgetRange, urgency, city, area }) {
  const required = { title, description, category, budgetRange, urgency, city, area };
  const missing = Object.entries(required)
    .filter(([, value]) => typeof value !== 'string' || !value.trim())
    .map(([field]) => field);

  if (missing.length) return `Missing required fields: ${missing.join(', ')}`;
  if (title.trim().length < 5 || title.trim().length > 120) {
    return 'Title must be between 5 and 120 characters';
  }
  if (description.trim().length < 20 || description.trim().length > 5000) {
    return 'Description must be between 20 and 5,000 characters';
  }
  if (city.trim().length > 100 || area.trim().length > 150) {
    return 'Location fields are too long';
  }
  return null;
}

// Pricing guidance is advisory, so an estimator failure must never block
// posting or editing a job.
async function buildPricingEstimate(input) {
  try {
    return await estimatePrice(input);
  } catch (error) {
    console.warn('Pricing estimate failed:', error.message);
    return undefined;
  }
}

async function loadOwnedOpenJob(user, jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) throw new JobRuleError(400, 'Invalid job ID');
  const job = await Job.findById(jobId);
  if (!job) throw new JobRuleError(404, 'Job not found');
  if (String(job.customer) !== String(user._id)) throw new JobRuleError(403, 'Forbidden');
  if (job.status !== 'open') throw new JobRuleError(400, 'Only open jobs can be changed');
  return job;
}

async function createCustomerJob(user, fields) {
  const input = {
    title: String(fields.title || '').trim(),
    description: String(fields.description || '').trim(),
    category: String(fields.category || '').trim(),
    budgetRange: String(fields.budgetRange || '').trim(),
    urgency: String(fields.urgency || '').trim(),
    city: String(fields.city || '').trim(),
    area: String(fields.area || '').trim(),
  };
  const validationError = validateJobInput(input);
  if (validationError) throw new JobRuleError(400, validationError);
  const pricingEstimate = fields.pricingEstimate || await buildPricingEstimate({ ...input, quantity: fields.quantity });
  return Job.create({
    title: input.title,
    description: input.description,
    category: input.category,
    budgetRange: input.budgetRange,
    urgency: input.urgency,
    location: { city: input.city, area: input.area },
    customer: user._id,
    images: [],
    pricingEstimate,
  });
}

async function updateCustomerJob(user, jobId, changes) {
  const job = await loadOwnedOpenJob(user, jobId);
  const merged = {
    title: changes.title ?? job.title,
    description: changes.description ?? job.description,
    category: changes.category ?? job.category,
    budgetRange: changes.budgetRange ?? job.budgetRange,
    urgency: changes.urgency ?? job.urgency,
    city: changes.city ?? job.location.city,
    area: changes.area ?? job.location.area ?? '',
  };
  const validationError = validateJobInput(merged);
  if (validationError) throw new JobRuleError(400, validationError);

  job.title = merged.title.trim();
  job.description = merged.description.trim();
  job.category = merged.category.trim();
  job.budgetRange = merged.budgetRange.trim();
  job.urgency = merged.urgency.trim();
  job.location = { city: merged.city.trim(), area: merged.area.trim() };
  if (['title', 'description', 'category', 'urgency', 'city'].some((field) => changes[field] !== undefined)) {
    const estimate = await buildPricingEstimate({ ...merged, quantity: job.pricingEstimate?.quantity });
    if (estimate) job.pricingEstimate = estimate;
  }
  await job.save();
  return job;
}

// Cancelling keeps the job for history (unlike DELETE) and closes its pending
// bids so workers are not left waiting.
async function cancelCustomerJob(user, jobId) {
  const job = await loadOwnedOpenJob(user, jobId);
  job.status = 'cancelled';
  await job.save();
  const pending = await Bid.find({ job: job._id, status: 'pending' }).select('worker').lean();
  await Bid.updateMany({ job: job._id, status: 'pending' }, { status: 'rejected' });
  return { job, affectedWorkers: pending.map((bid) => bid.worker) };
}

module.exports = {
  JobRuleError,
  validateJobInput,
  buildPricingEstimate,
  loadOwnedOpenJob,
  createCustomerJob,
  updateCustomerJob,
  cancelCustomerJob,
};
