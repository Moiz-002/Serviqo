const { Schema, model, Types } = require('mongoose');

const messageSchema = new Schema({
  conversation: { type: Types.ObjectId, ref: 'Conversation', required: true },
  sender: { type: Types.ObjectId, ref: 'User', required: true },
  text: { type: String, default: '' },
  imageUrl: { type: String },
  // Voice note (Cloudinary audio URL) and its length in seconds.
  audioUrl: { type: String },
  audioDuration: { type: Number },
  // Shared location pin.
  location: {
    lat: { type: Number },
    lng: { type: Number },
    label: { type: String },
  },
  isRead: { type: Boolean, default: false },
  deliveryStatus: {
    type: String,
    enum: ['sent', 'delivered', 'read'],
    default: 'sent',
  },
}, { timestamps: true });

function hasLocation(message) {
  return typeof message.location?.lat === 'number' && typeof message.location?.lng === 'number';
}

messageSchema.pre('validate', function validateMessageContent(next) {
  if (!this.text?.trim() && !this.imageUrl && !this.audioUrl && !hasLocation(this)) {
    this.invalidate('text', 'A message must contain text, an image, a voice note or a location');
  }
  next();
});

messageSchema.index({ conversation: 1, sender: 1, isRead: 1 });

const Message = model('Message', messageSchema);

module.exports = Message;
