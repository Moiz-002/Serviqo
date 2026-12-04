// Simulated payment gateway (Module 6, FE-1). It validates input the way a
// real gateway would and returns an approve/decline outcome, but it never
// contacts a bank or wallet and never moves money.
//
// Demo test instruments (documented in the UI so examiners can try them):
//   Card  4242 4242 4242 4242  -> approved
//   Card  4000 0000 0000 0002  -> declined (card declined)
//   Card  4000 0000 0000 9995  -> declined (insufficient funds)
//   Wallet number ending 0000  -> declined (wallet account not found)
// Any other valid card or wallet number is approved.

const crypto = require('crypto');

const METHODS = ['card', 'jazzcash', 'easypaisa'];
const WALLET_LABELS = { jazzcash: 'JazzCash', easypaisa: 'EasyPaisa' };

function digitsOnly(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).replace(/[\s-]/g, '') : '';
}

function passesLuhn(number) {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i -= 1) {
    let digit = Number(number[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

function cardBrand(number) {
  if (/^4/.test(number)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(number)) return 'Mastercard';
  if (/^3[47]/.test(number)) return 'Amex';
  if (/^62/.test(number)) return 'UnionPay';
  return 'Card';
}

function parseExpiry(value) {
  const match = /^(\d{2})\s*\/\s*(\d{2}|\d{4})$/.exec(typeof value === 'string' ? value.trim() : '');
  if (!match) return null;
  const month = Number(match[1]);
  const year = match[2].length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { month, year };
}

// Returns { error } for invalid input, or { instrumentLabel, approved, failureReason }.
function processSimulatedPayment(method, details = {}, now = new Date()) {
  if (!METHODS.includes(method)) return { error: 'Choose a payment method: card, JazzCash or EasyPaisa' };

  if (method === 'card') {
    const number = digitsOnly(details.cardNumber);
    if (!/^\d{13,19}$/.test(number) || !passesLuhn(number)) return { error: 'Enter a valid card number' };
    const expiry = parseExpiry(details.expiry);
    if (!expiry) return { error: 'Enter the expiry date as MM/YY' };
    const endOfExpiryMonth = new Date(expiry.year, expiry.month, 0, 23, 59, 59);
    if (endOfExpiryMonth < now) return { error: 'This card has expired' };
    if (!/^\d{3,4}$/.test(digitsOnly(details.cvc))) return { error: 'Enter the 3 or 4 digit security code' };
    const name = typeof details.cardholderName === 'string' ? details.cardholderName.trim() : '';
    if (name.length < 2 || name.length > 80) return { error: 'Enter the name on the card' };

    const instrumentLabel = `${cardBrand(number)} •••• ${number.slice(-4)}`;
    if (number.endsWith('0002')) return { instrumentLabel, approved: false, failureReason: 'Card declined by the issuing bank (demo test card)' };
    if (number.endsWith('9995')) return { instrumentLabel, approved: false, failureReason: 'Insufficient funds (demo test card)' };
    return { instrumentLabel, approved: true };
  }

  // Pakistani mobile wallets: 03XXXXXXXXX, also accepted as +923XXXXXXXXX.
  let wallet = digitsOnly(details.walletNumber).replace(/^\+/, '');
  if (/^923\d{9}$/.test(wallet)) wallet = `0${wallet.slice(2)}`;
  if (!/^03\d{9}$/.test(wallet)) return { error: 'Enter a mobile wallet number like 03001234567' };
  const instrumentLabel = `${WALLET_LABELS[method]} •••• ${wallet.slice(-4)}`;
  if (wallet.endsWith('0000')) return { instrumentLabel, approved: false, failureReason: 'Wallet account not found (demo test number)' };
  return { instrumentLabel, approved: true };
}

function generateReference(prefix) {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${date}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

module.exports = { METHODS, processSimulatedPayment, generateReference, passesLuhn };
