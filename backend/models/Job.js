const { Schema, model, Types } = require('mongoose');

const pricingEstimateSchema = new Schema({
  min: { type: Number, min: 0 },
  max: { type: Number, min: 0 },
  currency: { type: String, default: 'PKR' },
  confidence: { type: String, enum: ['high', 'medium', 'low', 'fallback'] },
  source: { type: String, enum: ['reference', 'historical', 'hybrid', 'fallback'] },
  summary: { type: String },
  analysisMode: { type: String, enum: ['gemini_hybrid', 'keyword'] },
  aiSummary: { type: String },
  complexity: { type: String, enum: ['simple', 'standard', 'complex'] },
  missingDetails: [{ type: String }],
  factors: [{ type: String }],
  drivers: [{
    _id: false,
    key: { type: String },
    label: { type: String },
    detail: { type: String },
    effect: { type: String, enum: ['increase', 'decrease', 'neutral'] },
  }],
  quantity: { type: Number, min: 1 },
  referenceRateCount: { type: Number, min: 0 },
  historicalJobCount: { type: Number, min: 0 },
  calibrationFactor: { type: Number, min: 0 },
  modelVersion: { type: String },
  generatedAt: { type: Date },
  disclaimer: { type: String },
}, { _id: false });

const jobSchema = new Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  category: { type: String, required: true },
  budgetRange: { type: String, required: true },
  urgency: { type: String, required: true },
  location: {
    city: { type: String, required: true },
    area: { type: String },
  },
  status: {
    type: String,
    enum: ['open', 'active', 'completed', 'cancelled'],
    default: 'open',
  },
  customer: { type: Types.ObjectId, ref: 'User', required: true },
  assignedWorker: { type: Types.ObjectId, ref: 'User' },
  acceptedBid: { type: Types.ObjectId, ref: 'Bid' },
  // Simulated payment state (Module 6); set to 'paid' by the payments service.
  paymentStatus: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
  // Worker-reported progress on a hired (active) job, in order.
  progress: { type: String, enum: ['hired', 'on_the_way', 'arrived', 'started', 'work_done'], default: undefined },
  progressHistory: [{
    _id: false,
    step: { type: String, enum: ['on_the_way', 'arrived', 'started', 'work_done'] },
    note: { type: String, maxlength: 200 },
    at: { type: Date, default: Date.now },
  }],
  pricingEstimate: { type: pricingEstimateSchema },
  images: [{ type: String }],
  totalBids: { type: Number, default: 0 },
}, { timestamps: true });

jobSchema.index({ customer: 1 });

const Job = model('Job', jobSchema);
Job.PROGRESS_STEPS = ['on_the_way', 'arrived', 'started', 'work_done'];

module.exports = Job;
