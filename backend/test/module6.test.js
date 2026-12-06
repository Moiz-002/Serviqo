// Module 6: commission rules and payment references.
const test = require('node:test');
const assert = require('node:assert/strict');

const { calculateCommission, getCommissionRules, DEFAULT_RULES } = require('../services/commission');
const { generateReference } = require('../services/paymentGateway');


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

test('references are unique and prefixed', () => {
  const refs = new Set(Array.from({ length: 200 }, () => generateReference('SIM')));
  assert.equal(refs.size, 200);
  for (const ref of refs) assert.match(ref, /^SIM-\d{8}-[0-9A-F]{8}$/);
});
