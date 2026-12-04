const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const PricingFeedback = require('../models/PricingFeedback');
const { aiServiceUrl, aiServiceHeaders } = require('./aiService');

const MODEL_VERSION = 'pricing-v3';
const MARKET_RATES_PATH = path.join(__dirname, '..', 'dataset', 'reference', 'market_rates.csv');
const REFERENCE_CITY = 'Islamabad';
const URGENCY_MULTIPLIERS = { emergency: 1.25, today: 1.1, scheduled: 1, flexible: 0.95 };
const TOKEN_PATTERN = /[a-z0-9+#.-]+/gi;
const GENERIC_TOKENS = new Set(['a', 'an', 'and', 'the', 'for', 'with', 'service', 'repair', 'installation', 'need', 'my', 'in', 'of', 'to', 'is', 'it', 'on', 'at']);
const CALIBRATION_MIN_SAMPLES = 5;
const CALIBRATION_BOUNDS = [0.75, 1.35];
const FEEDBACK_MIN_SAMPLES = 5;
const FEEDBACK_MAX_NUDGE = 0.05;
const HISTORY_WEIGHT = 0.6;
const COMPLEXITY_MULTIPLIERS = { simple: 0.9, standard: 1, complex: 1.2 };
const MAX_AI_COMPARABLES = 100;
const AI_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_CACHE_MAX_ITEMS = 200;
const aiCache = new Map();
const DISCLAIMER = 'This estimate is guidance only. A worker proposal and final agreement may differ.';
let marketRates;

function tokens(value) {
  return new Set(String(value || '').toLowerCase().match(TOKEN_PATTERN) || []);
}

// Light suffix stripping so "leaking", "leaks" and "leak" compare equal.
function stem(token) {
  if (token.length <= 4) return token;
  return token.replace(/(ing|ed|es|s)$/, '');
}

function contentTokens(value) {
  return new Set([...tokens(value)].filter((token) => !GENERIC_TOKENS.has(token)).map(stem));
}

function sameText(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function categoryPattern(category) {
  return new RegExp(`^${String(category).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

function parseMarketRates() {
  if (marketRates) return marketRates;
  if (!fs.existsSync(MARKET_RATES_PATH)) return [];
  const lines = fs.readFileSync(MARKET_RATES_PATH, 'utf8').trim().split(/\r?\n/);
  const headers = lines.shift().split(',');
  marketRates = lines.map((line, index) => {
    const values = line.split(',');
    return { ...Object.fromEntries(headers.map((header, column) => [header, values[column] || ''])), line: index };
  }).map((row) => ({
    id: `rate-${row.line}`,
    category: row.category.trim(),
    serviceType: row.service_type.trim(),
    unit: row.unit.trim().toLowerCase(),
    min: Number(row.min_pkr),
    max: Number(row.max_pkr),
    relatedSkills: row.related_skills.split(';').map((skill) => skill.trim()).filter(Boolean),
  })).filter((row) => row.category && Number.isFinite(row.min) && Number.isFinite(row.max));
  return marketRates;
}

function roundPkr(value) {
  const step = value < 10000 ? 500 : 1000;
  return Math.max(step, Math.round(value / step) * step);
}

function normalizeRange(min, max) {
  return { min: roundPkr(Math.min(min, max)), max: roundPkr(Math.max(min, max)) };
}

function clampQuantity(value) {
  return Math.min(Math.max(Math.floor(Number(value)) || 1, 1), 100);
}

function formatPkr(value) {
  return `Rs ${Math.round(value).toLocaleString('en-US')}`;
}

function percentChange(multiplier) {
  const percent = Math.round((multiplier - 1) * 100);
  return `${percent > 0 ? '+' : ''}${percent}%`;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function categoryRates(category) {
  return parseMarketRates().filter((rate) => sameText(rate.category, category));
}

// Keyword matcher used when the AI agent is unavailable: scores each rate by
// the distinctive request words it shares, with service-name words counting
// double, so "leaking kitchen tap" prefers tap and leak rates.
function keywordMatches(input, rates) {
  const requestTokens = contentTokens(`${input.title} ${input.description}`);
  const scored = rates.map((rate) => {
    const nameHits = [...contentTokens(rate.serviceType)].filter((token) => requestTokens.has(token)).length;
    const skillHits = [...contentTokens(rate.relatedSkills.join(' '))].filter((token) => requestTokens.has(token)).length;
    return { rate, score: nameHits * 2 + skillHits };
  });
  const bestScore = Math.max(...scored.map((item) => item.score));
  return bestScore > 0 ? scored.filter((item) => item.score === bestScore).map((item) => item.rate) : [];
}

// An explicit quantity from the form wins; otherwise the AI agent may supply
// one it read from the description ("three fans").
function resolveQuantity(input, ai) {
  const explicit = clampQuantity(input.quantity);
  if (explicit > 1 || !(ai?.quantity > 1)) return { quantity: explicit, fromAi: false };
  return { quantity: clampQuantity(ai.quantity), fromAi: true };
}

function referenceEstimate(input, ai = null) {
  const rates = categoryRates(input.category);
  if (!rates.length) return null;

  const aiIds = new Set(ai?.matchedServiceIds || []);
  const aiMatches = rates.filter((rate) => aiIds.has(rate.id));
  const matching = aiMatches.length ? aiMatches : keywordMatches(input, rates);
  const selected = matching.length ? matching : rates;
  const { quantity, fromAi: quantityFromAi } = resolveQuantity(input, ai);
  const perUnit = selected.filter((rate) => rate.unit !== 'per job').length > selected.length / 2;
  const quantityMultiplier = perUnit ? quantity : 1;
  const urgencyMultiplier = URGENCY_MULTIPLIERS[String(input.urgency || '').toLowerCase()] || 1;
  const complexityMultiplier = COMPLEXITY_MULTIPLIERS[ai?.complexity] || 1;
  const baseMin = selected.reduce((sum, rate) => sum + rate.min, 0) / selected.length;
  const baseMax = selected.reduce((sum, rate) => sum + rate.max, 0) / selected.length;
  // Primary alternatives are averaged above; separate add-on tasks the AI
  // identified are added once on top.
  const addOnIds = new Set(aiMatches.length ? ai.addOnServiceIds || [] : []);
  const addOns = rates.filter((rate) => addOnIds.has(rate.id) && !aiIds.has(rate.id));
  const addOnMin = addOns.reduce((sum, rate) => sum + rate.min, 0);
  const addOnMax = addOns.reduce((sum, rate) => sum + rate.max, 0);
  const timingAndScope = urgencyMultiplier * complexityMultiplier;

  return {
    ...normalizeRange(
      (baseMin * quantityMultiplier + addOnMin) * timingAndScope,
      (baseMax * quantityMultiplier + addOnMax) * timingAndScope,
    ),
    addOns: addOns.map((rate) => rate.serviceType),
    addOnMin,
    addOnMax,
    baseMin,
    baseMax,
    count: selected.length,
    matchedService: matching.length > 0,
    matchedByAi: aiMatches.length > 0,
    matchedServices: matching.slice(0, 3).map((rate) => rate.serviceType),
    perUnit,
    unitLabel: new Set(selected.map((rate) => rate.unit)).size === 1 ? selected[0].unit : (perUnit ? 'per item' : 'per job'),
    quantity,
    quantityFromAi,
    quantityMultiplier,
    urgencyMultiplier,
    complexityMultiplier,
    source: 'reference',
  };
}

function historicalMatches(input, jobs) {
  const city = String(input.city || '').trim().toLowerCase();
  const requestTokens = contentTokens(`${input.title} ${input.description}`);
  return jobs.filter((job) => {
    if (!sameText(job.category, input.category)) return false;
    if (city && String(job.location?.city || '').trim().toLowerCase() !== city) return false;
    const textTokens = contentTokens(`${job.title} ${job.description}`);
    const overlap = [...requestTokens].filter((token) => textTokens.has(token));
    return overlap.length >= 1 || requestTokens.size < 2;
  });
}

// Accepted bids on assigned jobs are the only price labels: they are what a
// customer and worker actually agreed. Pending and rejected bids are ignored.
async function loadAcceptedJobs(category) {
  if (mongoose.connection.readyState !== 1) return [];
  const jobs = await Job.find({
    category: categoryPattern(category),
    status: { $in: ['active', 'completed'] },
    acceptedBid: { $exists: true, $ne: null },
  }).select('title description category location urgency acceptedBid pricingEstimate createdAt')
    .sort({ createdAt: -1 })
    .lean();
  if (!jobs.length) return [];
  const bids = await Bid.find({ _id: { $in: jobs.map((job) => job.acceptedBid) }, status: 'accepted' })
    .select('amount').lean();
  const amountByBid = new Map(bids
    .filter((bid) => Number.isFinite(Number(bid.amount)) && Number(bid.amount) > 0)
    .map((bid) => [String(bid._id), Number(bid.amount)]));
  return jobs
    .map((job) => ({ ...job, acceptedAmount: amountByBid.get(String(job.acceptedBid)) }))
    .filter((job) => job.acceptedAmount);
}

// Prefers past jobs the AI agent found semantically similar, then keyword
// matches in the same city, then the whole category.
function historicalEstimate(input, acceptedJobs, ai = null) {
  const semanticIds = new Set((ai?.comparableJobs || []).map((match) => match.id));
  let matches = acceptedJobs.filter((job) => semanticIds.has(String(job._id)));
  let scope = 'semantic';
  if (matches.length < 3) {
    matches = historicalMatches(input, acceptedJobs);
    scope = 'similar';
  }
  if (matches.length < 3) {
    matches = acceptedJobs.filter((job) => sameText(job.category, input.category));
    scope = 'category';
  }
  if (matches.length < 3) return null;
  const amounts = matches.map((job) => job.acceptedAmount).sort((a, b) => a - b);
  const lower = amounts[Math.floor((amounts.length - 1) * 0.25)];
  const upper = amounts[Math.floor((amounts.length - 1) * 0.75)];
  return {
    ...normalizeRange(lower, upper),
    median: median(amounts),
    count: amounts.length,
    scope,
    source: 'historical',
  };
}

function aiEnabled() {
  if (process.env.PRICING_AI_ENABLED === 'false') return false;
  return Boolean(process.env.GEMINI_API_KEY || process.env.AI_SERVICE_URL);
}

function aiCacheKey(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

// Asks the Python Pricing Advisor agent (Gemini + embeddings) to read the
// request. Returns null on any failure so the keyword engine takes over.
async function analyzeWithAi(input, acceptedJobs) {
  if (!aiEnabled()) return null;
  const payload = {
    job: {
      title: input.title,
      description: input.description,
      category: input.category,
      city: input.city || '',
      urgency: input.urgency || '',
      quantity: clampQuantity(input.quantity),
    },
    catalog: categoryRates(input.category).map((rate) => ({
      id: rate.id,
      serviceType: rate.serviceType,
      unit: rate.unit,
      relatedSkills: rate.relatedSkills.slice(0, 12),
    })),
    comparables: acceptedJobs.slice(0, MAX_AI_COMPARABLES).map((job) => ({
      id: String(job._id),
      title: String(job.title || '').slice(0, 120) || 'Service request',
      description: String(job.description || '').slice(0, 1000),
    })),
  };
  const key = aiCacheKey(payload);
  const cached = aiCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.PRICING_AI_TIMEOUT_MS) || 15_000);
  try {
    const response = await fetch(aiServiceUrl('/v1/pricing/analyze'), {
      method: 'POST',
      headers: aiServiceHeaders(),
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`AI pricing service returned ${response.status}`);
    const value = await response.json();
    if (!Array.isArray(value?.matchedServiceIds)) throw new Error('AI pricing service returned an invalid analysis');
    aiCache.set(key, { value, expiresAt: Date.now() + AI_CACHE_TTL_MS });
    if (aiCache.size > AI_CACHE_MAX_ITEMS) aiCache.delete(aiCache.keys().next().value);
    return value;
  } catch (error) {
    console.warn('AI pricing analysis unavailable; using keyword matching:', error.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Compares past estimate snapshots with the bid that was finally accepted.
// The ratio is taken against the uncalibrated midpoint so repeated
// calibration does not compound on itself.
function calibrationFromJobs(acceptedJobs) {
  const ratios = acceptedJobs
    .filter((job) => job.pricingEstimate?.max > 0)
    .map((job) => {
      const estimate = job.pricingEstimate;
      const applied = Number(estimate.calibrationFactor) || 1;
      const midpoint = ((estimate.min + estimate.max) / 2) / applied;
      return midpoint > 0 ? job.acceptedAmount / midpoint : null;
    })
    .filter((ratio) => Number.isFinite(ratio) && ratio > 0);
  if (ratios.length < CALIBRATION_MIN_SAMPLES) return { factor: 1, samples: ratios.length };
  const [low, high] = CALIBRATION_BOUNDS;
  return { factor: Math.min(Math.max(median(ratios), low), high), samples: ratios.length };
}

async function feedbackNudge(category) {
  if (mongoose.connection.readyState !== 1) return { factor: 1, samples: 0 };
  const rows = await PricingFeedback.aggregate([
    { $match: { category: categoryPattern(category) } },
    { $group: { _id: '$rating', count: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(rows.map((row) => [row._id, row.count]));
  const total = (counts.too_low || 0) + (counts.about_right || 0) + (counts.too_high || 0);
  if (total < FEEDBACK_MIN_SAMPLES) return { factor: 1, samples: total };
  const net = ((counts.too_low || 0) - (counts.too_high || 0)) / total;
  return { factor: 1 + net * FEEDBACK_MAX_NUDGE, samples: total };
}

function confidenceFor(source, reference, historical) {
  if (source === 'fallback') return 'fallback';
  if (historical?.count >= 10 && historical.scope !== 'category') return 'high';
  if (historical?.count >= 3 || reference?.matchedService) return 'medium';
  return 'low';
}

function buildDrivers(input, { reference, historical, calibration, feedback, ai }) {
  const drivers = [];
  if (ai?.summary) {
    drivers.push({
      key: 'ai_scope',
      label: 'AI read your request',
      detail: ai.summary,
      effect: 'neutral',
    });
  }
  if (!reference && !historical) {
    return [{
      key: 'data',
      label: 'Limited pricing data',
      detail: 'Serviqo does not have enough comparable prices for this service yet.',
      effect: 'neutral',
    }];
  }
  if (reference?.matchedService) {
    drivers.push({
      key: 'service',
      label: `Matched ${reference.matchedServices.join(', ')}`,
      detail: `${reference.matchedByAi ? 'Identified by AI from your description. ' : ''}Typical local rate ${formatPkr(reference.baseMin)}–${formatPkr(reference.baseMax)} ${reference.unitLabel}.`,
      effect: 'neutral',
    });
  } else if (reference) {
    drivers.push({
      key: 'service',
      label: `General ${input.category} rates`,
      detail: 'No specific service matched your description, so the average for this category was used. Adding detail improves accuracy.',
      effect: 'neutral',
    });
  }
  if (reference?.addOns?.length) {
    drivers.push({
      key: 'add_ons',
      label: `Plus ${reference.addOns.join(', ')}`,
      detail: `AI identified separate extra work, adding ${formatPkr(reference.addOnMin)}–${formatPkr(reference.addOnMax)}.`,
      effect: 'increase',
    });
  }
  if (reference?.quantityMultiplier > 1) {
    drivers.push({
      key: 'quantity',
      label: `${reference.quantity} items`,
      detail: reference.quantityFromAi
        ? 'AI found the item count in your description. This service is priced per item, so the range scales with it.'
        : 'This service is priced per item, so the range scales with quantity.',
      effect: 'increase',
    });
  }
  if (reference && reference.complexityMultiplier !== 1) {
    const complex = reference.complexityMultiplier > 1;
    drivers.push({
      key: 'complexity',
      label: `${complex ? 'More complex' : 'Simpler'} than a typical job (${percentChange(reference.complexityMultiplier)})`,
      detail: ai.complexityReasons?.length
        ? `AI noted: ${ai.complexityReasons.join('; ')}.`
        : 'AI judged the scope against a typical job for this service.',
      effect: complex ? 'increase' : 'decrease',
    });
  }
  const urgencyMultiplier = URGENCY_MULTIPLIERS[String(input.urgency || '').toLowerCase()] || 1;
  if (urgencyMultiplier !== 1) {
    drivers.push({
      key: 'urgency',
      label: `${input.urgency[0].toUpperCase()}${input.urgency.slice(1).toLowerCase()} timing (${percentChange(urgencyMultiplier)})`,
      detail: urgencyMultiplier > 1
        ? 'Faster turnaround usually costs more because workers rearrange their schedule.'
        : 'Flexible timing lets workers fit the job in, which often lowers the price.',
      effect: urgencyMultiplier > 1 ? 'increase' : 'decrease',
    });
  }
  if (historical) {
    drivers.push({
      key: 'history',
      label: `${historical.count} accepted Serviqo bids`,
      detail: historical.scope === 'semantic'
        ? `Blended with prices agreed on past ${input.category} jobs that AI found most similar to yours (median ${formatPkr(historical.median)}).`
        : historical.scope === 'similar'
        ? `Blended with prices agreed on similar ${input.category} jobs${input.city ? ` in ${input.city}` : ''} (median ${formatPkr(historical.median)}).`
        : `Blended with prices agreed on ${input.category} jobs (median ${formatPkr(historical.median)}).`,
      effect: 'neutral',
    });
  }
  if (calibration.factor !== 1) {
    drivers.push({
      key: 'calibration',
      label: `Accuracy adjustment (${percentChange(calibration.factor)})`,
      detail: `Past estimates were compared with ${calibration.samples} final accepted bids and corrected for bias.`,
      effect: calibration.factor > 1 ? 'increase' : 'decrease',
    });
  }
  if (feedback.factor !== 1) {
    drivers.push({
      key: 'feedback',
      label: `Customer feedback (${percentChange(feedback.factor)})`,
      detail: `${feedback.samples} customers rated earlier ${input.category} estimates.`,
      effect: feedback.factor > 1 ? 'increase' : 'decrease',
    });
  }
  if (reference && input.city && !sameText(input.city, REFERENCE_CITY) && !historical) {
    drivers.push({
      key: 'location',
      label: `Reference rates from ${REFERENCE_CITY}`,
      detail: `Prices in ${input.city} may differ. Local bids will improve this estimate over time.`,
      effect: 'neutral',
    });
  }
  return drivers;
}

function buildSummary(range, confidence, source, usedAi = false) {
  if (source === 'fallback') {
    return 'Not enough comparable pricing data is available yet. Choose the budget that feels right and compare worker proposals.';
  }
  const basis = {
    reference: 'local market reference rates',
    historical: 'prices agreed on similar Serviqo jobs',
    hybrid: 'local market rates and prices agreed on similar Serviqo jobs',
  }[source];
  const analysis = usedAi ? 'AI analysis of your request matched against ' : '';
  return `Most similar jobs cost ${formatPkr(range.min)}–${formatPkr(range.max)}, based on ${analysis}${basis}. Confidence is ${confidence}.`;
}

// Pipeline: load agreed prices -> AI agent reads the request (Gemini scope
// analysis + embedding retrieval) -> deterministic PKR arithmetic on reference
// rates and accepted bids -> bias correction -> explanation.
async function estimatePrice(input) {
  let acceptedJobs = [];
  let calibration = { factor: 1, samples: 0 };
  let feedback = { factor: 1, samples: 0 };
  try {
    acceptedJobs = await loadAcceptedJobs(input.category);
    calibration = calibrationFromJobs(acceptedJobs);
    feedback = await feedbackNudge(input.category);
  } catch (error) {
    console.warn('Pricing history unavailable:', error.message);
  }
  const ai = await analyzeWithAi(input, acceptedJobs);
  const reference = referenceEstimate(input, ai);
  const historical = historicalEstimate(input, acceptedJobs, ai);

  let range;
  let source = 'fallback';
  if (reference && historical) {
    range = {
      min: reference.min * (1 - HISTORY_WEIGHT) + historical.min * HISTORY_WEIGHT,
      max: reference.max * (1 - HISTORY_WEIGHT) + historical.max * HISTORY_WEIGHT,
    };
    source = 'hybrid';
  } else if (historical) {
    range = { min: historical.min, max: historical.max };
    source = 'historical';
  } else if (reference) {
    range = { min: reference.min, max: reference.max };
    source = 'reference';
  }

  // Historical bids already reflect real agreed prices, so the bias correction
  // only applies to reference-driven estimates.
  if (source !== 'reference') calibration = { factor: 1, samples: calibration.samples };
  if (source === 'fallback') feedback = { factor: 1, samples: feedback.samples };
  const adjustment = calibration.factor * feedback.factor;
  range = range ? normalizeRange(range.min * adjustment, range.max * adjustment) : { min: 0, max: 0 };

  const confidence = confidenceFor(source, reference, historical);
  const drivers = buildDrivers(input, { reference, historical, calibration, feedback, ai });
  return {
    ...range,
    currency: 'PKR',
    confidence,
    source,
    analysisMode: ai ? 'gemini_hybrid' : 'keyword',
    summary: buildSummary(range, confidence, source, Boolean(ai)),
    aiSummary: ai?.summary || '',
    complexity: ai?.complexity || 'standard',
    missingDetails: ai?.missingDetails || [],
    factors: drivers.map((driver) => driver.label),
    drivers,
    quantity: reference?.quantity || clampQuantity(input.quantity),
    referenceRateCount: reference?.count || 0,
    historicalJobCount: historical?.count || 0,
    calibrationFactor: Math.round(calibration.factor * 1000) / 1000,
    modelVersion: MODEL_VERSION,
    generatedAt: new Date(),
    disclaimer: DISCLAIMER,
  };
}

// Classifies a worker's bid against the saved guidance so customers can judge
// proposals. A 10% tolerance avoids flagging bids just outside a rounded range.
function compareAmount(amount, estimate, tolerance = 0.1) {
  const value = Number(amount);
  if (!estimate?.max || !Number.isFinite(value) || value <= 0) return null;
  if (value < estimate.min * (1 - tolerance)) {
    return { position: 'below', percent: Math.round((1 - value / estimate.min) * 100) };
  }
  if (value > estimate.max * (1 + tolerance)) {
    return { position: 'above', percent: Math.round((value / estimate.max - 1) * 100) };
  }
  return { position: 'within', percent: 0 };
}

function summarizePerformance(acceptedJobs, feedbackRows = []) {
  const evaluated = acceptedJobs.filter((job) => job.pricingEstimate?.max > 0);
  const byCategory = new Map();
  const errors = [];
  const biases = [];
  let withinRange = 0;
  for (const job of evaluated) {
    const { min, max } = job.pricingEstimate;
    const midpoint = (min + max) / 2;
    const inside = job.acceptedAmount >= min && job.acceptedAmount <= max;
    const bias = (job.acceptedAmount - midpoint) / midpoint;
    if (inside) withinRange += 1;
    errors.push(Math.abs(bias));
    biases.push(bias);
    const key = job.category;
    const bucket = byCategory.get(key) || { category: key, evaluated: 0, withinRange: 0, errors: [], jobs: [] };
    bucket.evaluated += 1;
    bucket.withinRange += inside ? 1 : 0;
    bucket.errors.push(Math.abs(bias));
    bucket.jobs.push(job);
    byCategory.set(key, bucket);
  }
  const feedback = { too_low: 0, about_right: 0, too_high: 0 };
  for (const row of feedbackRows) {
    if (feedback[row._id?.rating] !== undefined) feedback[row._id.rating] += row.count;
  }
  const feedbackByCategory = new Map();
  for (const row of feedbackRows) {
    const bucket = feedbackByCategory.get(row._id.category) || { too_low: 0, about_right: 0, too_high: 0 };
    if (bucket[row._id.rating] !== undefined) bucket[row._id.rating] += row.count;
    feedbackByCategory.set(row._id.category, bucket);
  }
  const toPercent = (value) => (value === null ? null : Math.round(value * 1000) / 10);
  const categories = new Set([...byCategory.keys(), ...feedbackByCategory.keys()]);
  return {
    modelVersion: MODEL_VERSION,
    evaluatedJobs: evaluated.length,
    withinRangeRate: evaluated.length ? toPercent(withinRange / evaluated.length) : null,
    medianAbsoluteError: toPercent(median(errors)),
    meanBias: biases.length ? toPercent(biases.reduce((sum, value) => sum + value, 0) / biases.length) : null,
    feedback,
    categories: [...categories].sort().map((category) => {
      const bucket = byCategory.get(category);
      return {
        category,
        evaluated: bucket?.evaluated || 0,
        withinRangeRate: bucket ? toPercent(bucket.withinRange / bucket.evaluated) : null,
        medianAbsoluteError: bucket ? toPercent(median(bucket.errors)) : null,
        calibrationFactor: bucket ? calibrationFromJobs(bucket.jobs).factor : 1,
        feedback: feedbackByCategory.get(category) || { too_low: 0, about_right: 0, too_high: 0 },
      };
    }),
  };
}

async function getPerformance() {
  const jobs = await Job.find({
    status: { $in: ['active', 'completed'] },
    acceptedBid: { $exists: true, $ne: null },
    'pricingEstimate.max': { $gt: 0 },
  }).select('category acceptedBid pricingEstimate').lean();
  const bids = await Bid.find({ _id: { $in: jobs.map((job) => job.acceptedBid) }, status: 'accepted' })
    .select('amount').lean();
  const amountByBid = new Map(bids.map((bid) => [String(bid._id), Number(bid.amount)]));
  const acceptedJobs = jobs
    .map((job) => ({ ...job, acceptedAmount: amountByBid.get(String(job.acceptedBid)) }))
    .filter((job) => job.acceptedAmount > 0);
  const feedbackRows = await PricingFeedback.aggregate([
    { $group: { _id: { category: '$category', rating: '$rating' }, count: { $sum: 1 } } },
  ]);
  return summarizePerformance(acceptedJobs, feedbackRows);
}

module.exports = {
  MODEL_VERSION,
  URGENCY_MULTIPLIERS,
  estimatePrice,
  referenceEstimate,
  historicalMatches,
  historicalEstimate,
  calibrationFromJobs,
  compareAmount,
  analyzeWithAi,
  clearAiCache: () => aiCache.clear(),
  summarizePerformance,
  getPerformance,
  normalizeRange,
};
