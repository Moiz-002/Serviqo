const { Schema, model, Types } = require('mongoose');

const PRICING_FEEDBACK_RATINGS = ['too_low', 'about_right', 'too_high'];

const pricingFeedbackSchema = new Schema({
  job: { type: Types.ObjectId, ref: 'Job', required: true },
  customer: { type: Types.ObjectId, ref: 'User', required: true },
  category: { type: String, required: true, trim: true },
  rating: { type: String, enum: PRICING_FEEDBACK_RATINGS, required: true },
  estimateMin: { type: Number, min: 0 },
  estimateMax: { type: Number, min: 0 },
  modelVersion: { type: String },
}, { timestamps: true });

pricingFeedbackSchema.index({ job: 1, customer: 1 }, { unique: true });
pricingFeedbackSchema.index({ category: 1, rating: 1 });

module.exports = model('PricingFeedback', pricingFeedbackSchema);
module.exports.PRICING_FEEDBACK_RATINGS = PRICING_FEEDBACK_RATINGS;
