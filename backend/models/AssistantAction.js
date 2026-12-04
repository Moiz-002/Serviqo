const { Schema, model, Types } = require('mongoose');

const AUDIT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// A change the assistant prepared but the user has not yet confirmed (FE-9).
// `expiresAt` bounds how long it can be confirmed; `purgeAt` keeps the record
// (including confirmed actions) for a month as an audit trail.
const assistantActionSchema = new Schema({
  conversation: { type: Types.ObjectId, ref: 'AssistantConversation', required: true, index: true },
  user: { type: Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, enum: ['create_job', 'update_job', 'cancel_job'], required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  summary: { type: String, default: '', maxlength: 600 },
  language: { type: String, enum: ['en', 'ur'], default: 'en' },
  status: {
    type: String,
    enum: ['pending_confirmation', 'processing', 'confirmed', 'cancelled', 'failed'],
    default: 'pending_confirmation',
  },
  expiresAt: { type: Date, required: true },
  purgeAt: { type: Date, default: () => new Date(Date.now() + AUDIT_RETENTION_MS), index: { expires: 0 } },
  result: { type: Schema.Types.Mixed },
  error: { type: String },
  confirmedAt: { type: Date },
}, { timestamps: true });

module.exports = model('AssistantAction', assistantActionSchema);
