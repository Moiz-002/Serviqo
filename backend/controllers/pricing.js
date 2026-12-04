const mongoose = require('mongoose');
const Job = require('../models/Job');
const PricingFeedback = require('../models/PricingFeedback');
const { PRICING_FEEDBACK_RATINGS } = require('../models/PricingFeedback');
const { estimatePrice, getPerformance } = require('../services/pricing');

function validateInput(body = {}) {
  const fields = ['title', 'description', 'category', 'city', 'urgency'];
  const missing = fields.filter((field) => typeof body[field] !== 'string' || !body[field].trim());
  if (missing.length) return `Missing required fields: ${missing.join(', ')}`;
  if (body.title.trim().length > 120 || body.description.trim().length > 5000) {
    return 'Title or description is too long';
  }
  if (body.city.trim().length > 100 || body.category.trim().length > 100) {
    return 'Category or city is too long';
  }
  if (body.quantity !== undefined && body.quantity !== ''
    && (!Number.isInteger(Number(body.quantity)) || Number(body.quantity) < 1 || Number(body.quantity) > 100)) {
    return 'Quantity must be a whole number from 1 to 100';
  }
  return null;
}

async function getEstimate(req, res) {
  const validationError = validateInput(req.body);
  if (validationError) return res.status(400).json({ error: validationError });
  const estimate = await estimatePrice({
    title: req.body.title.trim(),
    description: req.body.description.trim(),
    category: req.body.category.trim(),
    city: req.body.city.trim(),
    area: String(req.body.area || '').trim(),
    urgency: req.body.urgency.trim(),
    quantity: req.body.quantity,
  });
  return res.json({ estimate });
}

async function submitFeedback(req, res) {
  const { jobId } = req.params;
  const { rating } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(jobId)) return res.status(400).json({ error: 'Invalid job ID' });
  if (!PRICING_FEEDBACK_RATINGS.includes(rating)) {
    return res.status(400).json({ error: `Rating must be one of: ${PRICING_FEEDBACK_RATINGS.join(', ')}` });
  }
  const job = await Job.findOne({ _id: jobId, customer: req.user._id }).select('_id category pricingEstimate');
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!(job.pricingEstimate?.max > 0)) {
    return res.status(400).json({ error: 'This job has no pricing estimate to rate' });
  }
  const feedback = await PricingFeedback.findOneAndUpdate(
    { job: job._id, customer: req.user._id },
    {
      $set: {
        category: job.category,
        rating,
        estimateMin: job.pricingEstimate.min,
        estimateMax: job.pricingEstimate.max,
        modelVersion: job.pricingEstimate.modelVersion,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return res.json({ message: 'Pricing feedback recorded', rating: feedback.rating });
}

async function getFeedback(req, res) {
  const { jobId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(jobId)) return res.status(400).json({ error: 'Invalid job ID' });
  const feedback = await PricingFeedback.findOne({ job: jobId, customer: req.user._id }).select('rating').lean();
  return res.json({ rating: feedback?.rating || null });
}

async function getPricingPerformance(req, res) {
  return res.json({ performance: await getPerformance() });
}

module.exports = {
  getEstimate,
  submitFeedback,
  getFeedback,
  getPricingPerformance,
  validateInput,
};
