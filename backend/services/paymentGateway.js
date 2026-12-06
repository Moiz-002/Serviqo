// Payment references. Payments themselves are processed by Safepay hosted
// checkout (services/safepay.js).
const crypto = require('crypto');

function generateReference(prefix) {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${date}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

module.exports = { generateReference };
