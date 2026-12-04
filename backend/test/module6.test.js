// Module 6: commission rules and the simulated payment gateway.
const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateCommission, getCommissionRules, DEFAULT_RULES } = require('../services/commission');
const { processSimulatedPayment, passesLuhn, generateReference } = require('../services/paymentGateway');

const FUTURE = '12/40';
const card = (cardNumber, extra = {}) => ({ cardNumber, expiry: FUTURE, cvc: '123', cardholderName: 'Ayesha Khan', ...extra });

test('commission uses the tier that matches the amount', () => {
  assert.deepEqual(
    { rate: calculateCommission(4000).commissionRate, fee: calculateCommission(4000).commissionAmount },
    { rate: 0.10, fee: 400 },
  );
  assert.equal(calculateCommission(5000).commissionRate, 0.10, 'tier upper bound is inclusive');
  assert.equal(calculateCommission(5001).commissionRate, 0.08);
  assert.equal(calculateCommission(20000).commissionAmount, 1600);
  assert.equal(calculateCommission(50000).commissionRate, 0.06);
  assert.equal(calculateCommission(50000).commissionAmount, 3000);
});

test('worker payout plus commission always equals the amount', () => {
  for (const amount of [1, 49.99, 300, 4999.5, 12345.67, 999999]) {
    const result = calculateCommission(amount);
    assert.equal(Math.round((result.workerPayout + result.commissionAmount) * 100) / 100, result.amount);
    assert.ok(result.workerPayout >= 0);
  }
});

test('minimum fee applies to small jobs but never exceeds the amount', () => {
  const small = calculateCommission(300);
  assert.equal(small.commissionAmount, DEFAULT_RULES.minimumFee);
  assert.equal(small.minimumFeeApplied, true);
  const tiny = calculateCommission(30);
  assert.equal(tiny.commissionAmount, 30);
  assert.equal(tiny.workerPayout, 0);
});

test('commission rejects zero, negative and non-numeric amounts', () => {
  for (const bad of [0, -5, 'abc', NaN, null]) {
    assert.throws(() => calculateCommission(bad));
  }
});

test('COMMISSION_RULES overrides defaults and invalid config falls back', (t) => {
  const original = process.env.COMMISSION_RULES;
  t.after(() => {
    if (original === undefined) delete process.env.COMMISSION_RULES;
    else process.env.COMMISSION_RULES = original;
  });
  process.env.COMMISSION_RULES = JSON.stringify({ minimumFee: 0, tiers: [{ upTo: null, rate: 0.05 }] });
  assert.equal(calculateCommission(10000).commissionAmount, 500);

  const warn = t.mock.method(console, 'warn', () => {});
  process.env.COMMISSION_RULES = JSON.stringify({ tiers: [{ rate: 1.5 }] });
  assert.equal(getCommissionRules(), DEFAULT_RULES);
  process.env.COMMISSION_RULES = '{not json';
  assert.equal(getCommissionRules(), DEFAULT_RULES);
  assert.equal(warn.mock.callCount(), 2);
});

test('Luhn check accepts real test numbers and rejects typos', () => {
  assert.equal(passesLuhn('4242424242424242'), true);
  assert.equal(passesLuhn('4000000000000002'), true);
  assert.equal(passesLuhn('4242424242424241'), false);
});

test('gateway approves a valid card and stores only a masked label', () => {
  const result = processSimulatedPayment('card', card('4242 4242 4242 4242'));
  assert.equal(result.approved, true);
  assert.equal(result.instrumentLabel, 'Visa •••• 4242');
  assert.equal(JSON.stringify(result).includes('4242424242424242'), false);
});

test('gateway declines the documented test cards', () => {
  const declined = processSimulatedPayment('card', card('4000000000000002'));
  assert.equal(declined.approved, false);
  assert.match(declined.failureReason, /declined/i);
  const insufficient = processSimulatedPayment('card', card('4000000000009995'));
  assert.equal(insufficient.approved, false);
  assert.match(insufficient.failureReason, /insufficient/i);
});

test('gateway validates card fields', () => {
  assert.match(processSimulatedPayment('card', card('4242424242424241')).error, /card number/);
  assert.match(processSimulatedPayment('card', card('4242424242424242', { expiry: '13/30' })).error, /MM\/YY/);
  assert.match(processSimulatedPayment('card', card('4242424242424242', { expiry: '01/20' })).error, /expired/);
  assert.match(processSimulatedPayment('card', card('4242424242424242', { cvc: '1' })).error, /security code/);
  assert.match(processSimulatedPayment('card', card('4242424242424242', { cardholderName: ' ' })).error, /name/);
  assert.match(processSimulatedPayment('bitcoin', {}).error, /payment method/);
});

test('card expiring this month is still accepted', () => {
  const now = new Date(2026, 11, 15);
  const result = processSimulatedPayment('card', card('4242424242424242', { expiry: '12/26' }), now);
  assert.equal(result.approved, true);
});

test('mobile wallets accept local and international formats', () => {
  const local = processSimulatedPayment('jazzcash', { walletNumber: '0300-1234567' });
  assert.equal(local.approved, true);
  assert.equal(local.instrumentLabel, 'JazzCash •••• 4567');
  const intl = processSimulatedPayment('easypaisa', { walletNumber: '+923451234567' });
  assert.equal(intl.approved, true);
  assert.equal(intl.instrumentLabel, 'EasyPaisa •••• 4567');
  assert.match(processSimulatedPayment('easypaisa', { walletNumber: '12345' }).error, /wallet number/);
  assert.equal(processSimulatedPayment('jazzcash', { walletNumber: '03001230000' }).approved, false);
});

test('references are unique and prefixed', () => {
  const refs = new Set(Array.from({ length: 200 }, () => generateReference('SIM')));
  assert.equal(refs.size, 200);
  for (const ref of refs) assert.match(ref, /^SIM-\d{8}-[0-9A-F]{8}$/);
});
