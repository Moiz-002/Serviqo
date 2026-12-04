// Platform commission rules for simulated payments (Module 6, FE-3).
//
// Commission is tiered by the job amount: smaller jobs pay a higher rate so
// the platform fee stays meaningful, larger jobs a lower one so workers keep
// more. A minimum fee applies to tiny jobs, and the fee never exceeds the
// amount. The customer pays the agreed (accepted-bid) amount; the commission
// is deducted from the worker's payout.
//
// Override the defaults with COMMISSION_RULES, a JSON object such as
//   {"tiers":[{"upTo":5000,"rate":0.10},{"upTo":null,"rate":0.06}],"minimumFee":50}
// Tiers are checked in order; `upTo: null` matches any amount.

const DEFAULT_RULES = Object.freeze({
  currency: 'PKR',
  minimumFee: 50,
  tiers: Object.freeze([
    Object.freeze({ upTo: 5000, rate: 0.10, label: 'Up to PKR 5,000' }),
    Object.freeze({ upTo: 20000, rate: 0.08, label: 'PKR 5,001 – 20,000' }),
    Object.freeze({ upTo: null, rate: 0.06, label: 'Above PKR 20,000' }),
  ]),
});

function isValidRules(rules) {
  if (!rules || !Array.isArray(rules.tiers) || rules.tiers.length === 0) return false;
  if (rules.minimumFee !== undefined && !(Number(rules.minimumFee) >= 0)) return false;
  return rules.tiers.every((tier) => (
    tier
    && Number(tier.rate) >= 0
    && Number(tier.rate) < 1
    && (tier.upTo === null || tier.upTo === undefined || Number(tier.upTo) > 0)
  ));
}

function getCommissionRules() {
  const raw = process.env.COMMISSION_RULES;
  if (!raw) return DEFAULT_RULES;
  try {
    const parsed = JSON.parse(raw);
    if (isValidRules(parsed)) {
      return {
        currency: parsed.currency || DEFAULT_RULES.currency,
        minimumFee: Number(parsed.minimumFee ?? DEFAULT_RULES.minimumFee),
        tiers: parsed.tiers.map((tier) => ({
          upTo: tier.upTo === undefined || tier.upTo === null ? null : Number(tier.upTo),
          rate: Number(tier.rate),
          label: tier.label || (tier.upTo ? `Up to PKR ${Number(tier.upTo).toLocaleString('en-US')}` : 'Any amount'),
        })),
      };
    }
  } catch {
    // fall through to defaults
  }
  console.warn('COMMISSION_RULES is invalid; using the default commission rules.');
  return DEFAULT_RULES;
}

const roundMoney = (value) => Math.round(value * 100) / 100;

// Returns the full breakdown so clients can show how the fee was reached.
function calculateCommission(amount, rules = getCommissionRules()) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('Amount must be a positive number');
  }
  const tier = rules.tiers.find((candidate) => candidate.upTo === null || value <= candidate.upTo)
    || rules.tiers[rules.tiers.length - 1];
  const percentageFee = value * tier.rate;
  const minimumApplied = percentageFee < rules.minimumFee;
  const commissionAmount = roundMoney(Math.min(value, Math.max(percentageFee, rules.minimumFee)));

  return {
    amount: roundMoney(value),
    currency: rules.currency,
    commissionRate: tier.rate,
    commissionAmount,
    workerPayout: roundMoney(value - commissionAmount),
    tierLabel: tier.label,
    minimumFeeApplied: minimumApplied,
  };
}

module.exports = { DEFAULT_RULES, getCommissionRules, calculateCommission };
