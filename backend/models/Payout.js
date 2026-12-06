const { Schema, model, Types } = require('mongoose');

// A worker's withdrawal of earnings to a bank account or mobile wallet.
// Only the last 4 digits of the account are stored.
const payoutSchema = new Schema({
  worker: { type: Types.ObjectId, ref: 'User', required: true, index: true },
  amount: { type: Number, required: true, min: 1 },
  currency: { type: String, default: 'PKR' },
  method: { type: String, enum: ['bank', 'jazzcash', 'easypaisa'], required: true },
  bankName: { type: String },
  accountTitle: { type: String, required: true },
  accountLast4: { type: String, required: true },
  // pending: waiting for an administrator to send it (live mode).
  status: { type: String, enum: ['pending', 'completed', 'rejected'], required: true },
  reference: { type: String, required: true, unique: true },
  transferReference: { type: String },
  rejectionReason: { type: String },
  // live | sandbox: sandbox withdrawals move no real money.
  environment: { type: String, required: true },
  isSimulated: { type: Boolean, required: true },
  processedAt: { type: Date },
}, { timestamps: true });

payoutSchema.index({ status: 1, createdAt: -1 });

module.exports = model('Payout', payoutSchema);
