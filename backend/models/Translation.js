const { Schema, model } = require('mongoose');

// Cache of machine translations of content text (job titles, descriptions,
// reviews, messages, notifications). Keyed by a hash of target + source text,
// so identical text is translated once for every user and client.
const translationSchema = new Schema({
  key: { type: String, required: true, unique: true },
  target: { type: String, enum: ['ur', 'en'], required: true },
  translated: { type: String, required: true },
  hits: { type: Number, default: 0 },
  // Prompt revision that produced it (2 = place names written in Urdu).
  revision: { type: Number, default: 1 },
}, { timestamps: true });

module.exports = model('Translation', translationSchema);
