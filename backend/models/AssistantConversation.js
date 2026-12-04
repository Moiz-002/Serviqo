const { Schema, model, Types } = require('mongoose');

const assistantConversationSchema = new Schema({
  user: { type: Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['customer', 'worker'], required: true },
  language: { type: String, enum: ['en', 'ur', 'mixed'], default: 'en' },
  title: { type: String, default: '', maxlength: 80 },
  summary: { type: String, default: '' },
  // Job-request fields collected over several turns before a draft is ready.
  draft: { type: Schema.Types.Mixed, default: {} },
  lastMessageAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true, minimize: false });

module.exports = model('AssistantConversation', assistantConversationSchema);
