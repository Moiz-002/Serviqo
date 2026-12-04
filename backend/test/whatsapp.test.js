const test = require('node:test');
const assert = require('node:assert');
const { toWhatsAppNumber, getWhatsAppStatus } = require('../services/whatsapp');

test('phone numbers are converted to WhatsApp international format', () => {
  assert.strictEqual(toWhatsAppNumber('+923001234567'), '923001234567');
  assert.strictEqual(toWhatsAppNumber('03001234567'), '923001234567');
  assert.strictEqual(toWhatsAppNumber('3001234567'), '923001234567');
  assert.strictEqual(toWhatsAppNumber('00923001234567'), '923001234567');
  assert.strictEqual(toWhatsAppNumber('+44 7700 900123'), '447700900123');
});

test('status reports disabled when WhatsApp OTP is off', () => {
  const previous = process.env.WHATSAPP_OTP_ENABLED;
  process.env.WHATSAPP_OTP_ENABLED = 'false';
  assert.deepStrictEqual(getWhatsAppStatus(), { enabled: false });
  process.env.WHATSAPP_OTP_ENABLED = previous;
});
