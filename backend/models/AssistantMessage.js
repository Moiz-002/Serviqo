const { Schema, model, Types } = require('mongoose');

const assistantMessageSchema = new Schema({
  conversation: { type: Types.ObjectId, ref: 'AssistantConversation', required: true, index: true },
  user: { type: Types.ObjectId, ref: 'User', required: true },
  sender: { type: String, enum: ['user', 'assistant', 'tool'], required: true },
  text: { type: String, required: true, maxlength: 5000 },
  language: { type: String, enum: ['en', 'ur', 'mixed'], default: 'en' },
  inputMode: { type: String, enum: ['text', 'voice'], default: 'text' },
  toolName: { type: String },
  // Structured payload (job/bid cards, pending action) so web and mobile
  // clients can re-render a conversation from history.
  data: { type: Schema.Types.Mixed },
}, { timestamps: true });

assistantMessageSchema.index({ conversation: 1, createdAt: 1 });

module.exports = model('AssistantMessage', assistantMessageSchema);
