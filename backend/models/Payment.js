const { Schema, model, Types } = require('mongoose');

// A payment for a hired job (Module 6), processed by Safepay hosted checkout.
// Card and wallet details are entered on Safepay's own page, so Serviqo never
// stores them. Records created by the earlier demo gateway keep
// isSimulated: true and their original method.
const paymentSchema = new Schema({
  job: { type: Types.ObjectId, ref: 'Job', required: true },
  bid: { type: Types.ObjectId, ref: 'Bid', required: true },
  customer: { type: Types.ObjectId, ref: 'User', required: true },
  worker: { type: Types.ObjectId, ref: 'User', required: true },

  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'PKR' },
  commissionRate: { type: Number, required: true, min: 0 },
  commissionAmount: { type: Number, required: true, min: 0 },
  workerPayout: { type: Number, required: true, min: 0 },
  commissionTier: { type: String },

  method: { type: String, enum: ['safepay', 'card', 'jazzcash', 'easypaisa'], required: true },
  // Display only, e.g. "Safepay · VISA •••• 1096".
  instrumentLabel: { type: String },

  // pending: customer sent to Safepay, result not confirmed yet.
  status: { type: String, enum: ['pending', 'succeeded', 'failed'], required: true },
  failureReason: { type: String },

  reference: { type: String, required: true, unique: true },
  receiptNumber: { type: String, unique: true, sparse: true },
  isSimulated: { type: Boolean, default: true, immutable: true },
  paidAt: { type: Date },

  // Safepay details.
  gateway: { type: String, enum: ['safepay', 'simulated'], default: 'simulated' },
  gatewayEnvironment: { type: String }, // sandbox | production
  gatewayTracker: { type: String, unique: true, sparse: true }, // track_…
  gatewayState: { type: String }, // e.g. TRACKER_ENDED
  // Where the customer started (decides where Safepay's redirect lands).
  client: { type: String, enum: ['web', 'mobile'], default: 'web' },
  completedVia: { type: String, enum: ['return', 'cancel', 'webhook', 'status-check'] },
}, { timestamps: true });

paymentSchema.index({ customer: 1, createdAt: -1 });
paymentSchema.index({ worker: 1, createdAt: -1 });
// At most one successful payment per job, enforced by the database so two
// simultaneous checkouts cannot both succeed.
paymentSchema.index({ job: 1 }, { unique: true, partialFilterExpression: { status: 'succeeded' } });

module.exports = model('Payment', paymentSchema);
