// The AI agent is exercised with a mocked HTTP response below; keep the
// default path deterministic.
process.env.PRICING_AI_ENABLED = 'false';

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const Job = require('../models/Job');
const PricingFeedback = require('../models/PricingFeedback');
const pricing = require('../services/pricing');
const pricingController = require('../controllers/pricing');
const jobController = require('../controllers/job');

const jobId = '66d6a2e5e5d00a507b2b7f20';
const customerId = '66d6a2e5e5d00a507b2b7f21';
const workerId = '66d6a2e5e5d00a507b2b7f22';

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

function chainQuery(value) {
  return {
    select() { return this; },
    populate() { return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

const request = {
  title: 'Repair leaking kitchen tap',
  description: 'The kitchen tap has been leaking continuously and needs a professional repair.',
  category: 'Plumbing',
  city: 'Islamabad',
  area: 'F-10',
  urgency: 'scheduled',
};

const fanRequest = {
  title: 'Install ceiling fans',
  description: 'Need ceiling fans installed in the bedrooms. Wiring is already in place.',
  category: 'Electrical',
  city: 'Islamabad',
  urgency: 'scheduled',
};

function acceptedJob(amount, estimate, overrides = {}) {
  return {
    title: 'Fix leaking tap',
    description: 'Kitchen tap leak',
    category: 'Plumbing',
    location: { city: 'Islamabad' },
    acceptedAmount: amount,
    pricingEstimate: estimate,
    ...overrides,
  };
}

// FE-1 / FE-2: analyse the request and produce a range

test('pricing reference estimator returns a rounded PKR range for a known service', () => {
  const estimate = pricing.referenceEstimate(request);
  assert.ok(estimate);
  assert.equal(estimate.source, 'reference');
  assert.equal(estimate.matchedService, true);
  assert.equal(estimate.min % 500, 0);
  assert.ok(estimate.max > estimate.min);
});

test('pricing matches inflected request words to the relevant reference services', () => {
  const estimate = pricing.referenceEstimate(request);
  assert.ok(estimate.matchedServices.includes('Pipe Leak Repair'));
  assert.ok(estimate.matchedServices.some((name) => /Tap/.test(name)));
  assert.ok(!estimate.matchedServices.includes('Bathroom Renovation (MEP)'));
});

test('pricing scales per-item services by quantity but not per-job services', () => {
  const single = pricing.referenceEstimate(fanRequest);
  const triple = pricing.referenceEstimate({ ...fanRequest, quantity: 3 });
  assert.equal(single.perUnit, true);
  assert.ok(triple.max >= single.max * 2.5, `expected ${triple.max} to scale from ${single.max}`);

  const cleaning = {
    title: 'Deep cleaning for flat',
    description: 'Two bedroom flat needs deep cleaning before we move in.',
    category: 'Cleaning',
    city: 'Islamabad',
    urgency: 'scheduled',
  };
  const once = pricing.referenceEstimate(cleaning);
  const many = pricing.referenceEstimate({ ...cleaning, quantity: 4 });
  assert.equal(once.perUnit, false);
  assert.deepEqual([many.min, many.max], [once.min, once.max]);
});

test('pricing applies urgency multipliers in the expected direction', () => {
  const scheduled = pricing.referenceEstimate(request);
  const emergency = pricing.referenceEstimate({ ...request, urgency: 'emergency' });
  const flexible = pricing.referenceEstimate({ ...request, urgency: 'flexible' });
  assert.ok(emergency.max > scheduled.max);
  assert.ok(flexible.max <= scheduled.max);
});

test('pricing returns no reference estimate for an unknown category', () => {
  assert.equal(pricing.referenceEstimate({ ...request, category: 'Astrology' }), null);
});

test('pricing estimate for an unsupported category is an explicit fallback', async () => {
  const estimate = await pricing.estimatePrice({ ...request, category: 'Astrology', urgency: 'emergency' });
  assert.equal(estimate.min, 0);
  assert.equal(estimate.max, 0);
  assert.equal(estimate.confidence, 'fallback');
  assert.equal(estimate.source, 'fallback');
  assert.equal(estimate.drivers.length, 1);
  assert.equal(estimate.drivers[0].key, 'data');
});

// FE-4: explanations

test('pricing explains matched services, quantity, urgency and reference location', async () => {
  const estimate = await pricing.estimatePrice({ ...fanRequest, city: 'Lahore', urgency: 'emergency', quantity: 3 });
  const keys = estimate.drivers.map((driver) => driver.key);
  assert.deepEqual(keys, ['service', 'quantity', 'urgency', 'location']);
  assert.equal(estimate.drivers.find((driver) => driver.key === 'urgency').effect, 'increase');
  assert.match(estimate.summary, /Rs [\d,]+–Rs [\d,]+/);
  assert.deepEqual(estimate.factors, estimate.drivers.map((driver) => driver.label));
  assert.equal(estimate.quantity, 3);
  assert.equal(estimate.modelVersion, pricing.MODEL_VERSION);
  assert.match(estimate.disclaimer, /guidance only/i);
});

// FE-5: learning from accepted bids and feedback

test('historical estimate needs at least three accepted bids and uses the interquartile range', () => {
  assert.equal(pricing.historicalEstimate(request, [acceptedJob(1000), acceptedJob(2000)]), null);
  const history = pricing.historicalEstimate(request, [1000, 1500, 2000, 2500, 9000].map((amount) => acceptedJob(amount)));
  assert.equal(history.count, 5);
  assert.equal(history.scope, 'similar');
  assert.equal(history.median, 2000);
  assert.deepEqual([history.min, history.max], [1500, 2500]);
});

test('historical matching falls back to the whole category when similar jobs are scarce', () => {
  const unrelated = [1000, 2000, 3000].map((amount) => acceptedJob(amount, undefined, {
    title: 'Install geyser', description: 'Gas geyser fitting', location: { city: 'Karachi' },
  }));
  const history = pricing.historicalEstimate(request, unrelated);
  assert.equal(history.scope, 'category');
});

test('calibration waits for enough samples, corrects bias, and is clamped', () => {
  const estimate = { min: 1000, max: 3000, calibrationFactor: 1 };
  assert.equal(pricing.calibrationFromJobs([acceptedJob(2400, estimate)]).factor, 1);

  const underestimated = Array.from({ length: 6 }, () => acceptedJob(2400, estimate));
  assert.equal(pricing.calibrationFromJobs(underestimated).factor, 1.2);

  const extreme = Array.from({ length: 6 }, () => acceptedJob(20000, estimate));
  assert.equal(pricing.calibrationFromJobs(extreme).factor, 1.35);
});

test('calibration measures bias against the uncalibrated estimate so it does not compound', () => {
  // These estimates were already raised by 20% and the accepted bids match them.
  const calibrated = { min: 1200, max: 3600, calibrationFactor: 1.2 };
  const jobs = Array.from({ length: 5 }, () => acceptedJob(2400, calibrated));
  assert.equal(pricing.calibrationFromJobs(jobs).factor, 1.2);
});

test('performance summary reports in-range rate, error, bias and feedback by category', () => {
  const estimate = { min: 1000, max: 3000 };
  const summary = pricing.summarizePerformance([
    acceptedJob(2000, estimate),
    acceptedJob(2500, estimate),
    acceptedJob(4000, estimate),
    acceptedJob(5000, { min: 4000, max: 6000 }, { category: 'Electrical' }),
  ], [
    { _id: { category: 'Plumbing', rating: 'about_right' }, count: 2 },
    { _id: { category: 'Plumbing', rating: 'too_low' }, count: 1 },
  ]);
  assert.equal(summary.evaluatedJobs, 4);
  assert.equal(summary.withinRangeRate, 75);
  assert.deepEqual(summary.feedback, { too_low: 1, about_right: 2, too_high: 0 });
  const plumbing = summary.categories.find((row) => row.category === 'Plumbing');
  assert.equal(plumbing.evaluated, 3);
  assert.equal(plumbing.withinRangeRate, 66.7);
  assert.deepEqual(plumbing.feedback, { too_low: 1, about_right: 2, too_high: 0 });
  assert.equal(summary.categories.find((row) => row.category === 'Electrical').withinRangeRate, 100);
});

// FE-3: evaluating proposals

test('bid comparison flags bids clearly below, within, or above guidance', () => {
  const estimate = { min: 2000, max: 4000 };
  assert.deepEqual(pricing.compareAmount(3000, estimate), { position: 'within', percent: 0 });
  assert.deepEqual(pricing.compareAmount(4300, estimate), { position: 'within', percent: 0 });
  assert.deepEqual(pricing.compareAmount(6000, estimate), { position: 'above', percent: 50 });
  assert.deepEqual(pricing.compareAmount(1000, estimate), { position: 'below', percent: 50 });
  assert.equal(pricing.compareAmount(1000, { min: 0, max: 0 }), null);
});

// API controllers

test('pricing validation rejects incomplete and invalid quantity requests', () => {
  assert.match(pricingController.validateInput({ ...request, title: '' }), /title/i);
  assert.match(pricingController.validateInput({ ...request, quantity: 0 }), /quantity/i);
  assert.match(pricingController.validateInput({ ...request, quantity: 2.5 }), /quantity/i);
  assert.equal(pricingController.validateInput({ ...request, quantity: 2 }), null);
  assert.equal(pricingController.validateInput({ ...request, quantity: '' }), null);
});

test('pricing endpoint returns guidance without requiring historical database data', async () => {
  const res = response();
  await pricingController.getEstimate({ body: request }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.estimate.currency, 'PKR');
  assert.equal(res.body.estimate.source, 'reference');
  assert.ok(res.body.estimate.drivers.length > 0);
  assert.match(res.body.estimate.disclaimer, /guidance only/i);
});

test('pricing feedback validates the job ID and rating before database access', async (t) => {
  const findOne = t.mock.method(Job, 'findOne', () => chainQuery(null));
  let res = response();
  await pricingController.submitFeedback({ params: { jobId: 'bad' }, body: { rating: 'too_low' }, user: { _id: customerId } }, res);
  assert.equal(res.statusCode, 400);

  res = response();
  await pricingController.submitFeedback({ params: { jobId }, body: { rating: 'cheap' }, user: { _id: customerId } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /too_low, about_right, too_high/);
  assert.equal(findOne.mock.callCount(), 0);
});

test('pricing feedback is owner-scoped and requires a saved estimate', async (t) => {
  let filter;
  t.mock.method(Job, 'findOne', (query) => {
    filter = query;
    return chainQuery(null);
  });
  let res = response();
  await pricingController.submitFeedback({ params: { jobId }, body: { rating: 'too_low' }, user: { _id: customerId } }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(filter.customer, customerId);

  t.mock.restoreAll();
  t.mock.method(Job, 'findOne', () => chainQuery({ _id: jobId, category: 'Plumbing', pricingEstimate: { min: 0, max: 0 } }));
  res = response();
  await pricingController.submitFeedback({ params: { jobId }, body: { rating: 'too_low' }, user: { _id: customerId } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /no pricing estimate/i);
});

test('pricing feedback upserts one rating per job with the estimate snapshot', async (t) => {
  t.mock.method(Job, 'findOne', () => chainQuery({
    _id: jobId,
    category: 'Plumbing',
    pricingEstimate: { min: 1000, max: 2500, modelVersion: 'pricing-v2' },
  }));
  let upsert;
  t.mock.method(PricingFeedback, 'findOneAndUpdate', async (filter, update, options) => {
    upsert = { filter, update, options };
    return { rating: update.$set.rating };
  });
  const res = response();
  await pricingController.submitFeedback({ params: { jobId }, body: { rating: 'too_high' }, user: { _id: customerId } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.rating, 'too_high');
  assert.deepEqual(upsert.filter, { job: jobId, customer: customerId });
  assert.deepEqual(upsert.update.$set, {
    category: 'Plumbing', rating: 'too_high', estimateMin: 1000, estimateMax: 2500, modelVersion: 'pricing-v2',
  });
  assert.equal(upsert.options.upsert, true);
});

test('job details hide pricing guidance from workers but keep it for the owner', async (t) => {
  const job = () => ({
    _id: jobId,
    status: 'open',
    customer: { _id: customerId },
    pricingEstimate: { min: 1000, max: 2500 },
  });
  t.mock.method(Job, 'findById', () => chainQuery(job()));

  const workerRes = response();
  await jobController.getJobById({ params: { jobId }, user: { _id: workerId, role: 'worker' } }, workerRes);
  assert.equal(workerRes.statusCode, 200);
  assert.equal(workerRes.body.job.pricingEstimate, undefined);

  const ownerRes = response();
  await jobController.getJobById({ params: { jobId }, user: { _id: customerId, role: 'customer' } }, ownerRes);
  assert.deepEqual(ownerRes.body.job.pricingEstimate, { min: 1000, max: 2500 });
});

test('editing pricing-relevant job fields refreshes the saved estimate', async (t) => {
  const existing = {
    _id: jobId,
    customer: { toString: () => customerId },
    status: 'open',
    title: request.title,
    description: request.description,
    category: 'Plumbing',
    budgetRange: '500 - 2,000 PKR',
    urgency: 'scheduled',
    location: { city: 'Islamabad', area: 'F-10' },
    pricingEstimate: { min: 1000, max: 2500, quantity: 1 },
  };
  t.mock.method(Job, 'findById', async () => existing);
  let updates;
  t.mock.method(Job, 'findByIdAndUpdate', async (id, value) => {
    updates = value;
    return { ...existing, ...value };
  });

  const res = response();
  await jobController.updateJob({
    params: { jobId },
    body: { urgency: 'emergency' },
    user: { _id: customerId },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.ok(updates.pricingEstimate.max > 2500, 'emergency urgency should raise the refreshed estimate');
  assert.equal(updates.pricingEstimate.modelVersion, pricing.MODEL_VERSION);

  const budgetOnly = response();
  updates = undefined;
  await jobController.updateJob({
    params: { jobId },
    body: { budgetRange: '2,000 - 10,000 PKR' },
    user: { _id: customerId },
  }, budgetOnly);
  assert.equal(updates.pricingEstimate, undefined);
});

// AI agent integration (Gemini scope analysis + embedding retrieval)

function rateId(serviceType) {
  const rows = fs.readFileSync(path.join(__dirname, '..', 'dataset', 'reference', 'market_rates.csv'), 'utf8')
    .trim().split(String.fromCharCode(10)).map((line) => line.trim()).slice(1);
  return 'rate-' + rows.findIndex((line) => line.split(',')[1] === serviceType);
}

function withAi(t, analysis, { ok = true, status = 200 } = {}) {
  process.env.PRICING_AI_ENABLED = 'true';
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:8001';
  pricing.clearAiCache();
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), headers: options.headers });
    return { ok, status, json: async () => analysis };
  });
  t.after(() => {
    process.env.PRICING_AI_ENABLED = 'false';
    delete process.env.AI_SERVICE_URL;
    pricing.clearAiCache();
  });
  return calls;
}

const faucetRequest = {
  title: 'Faucet keeps dripping',
  description: 'Both bathroom faucets drip all night. One sits behind a vanity cabinet and is hard to reach.',
  category: 'Plumbing',
  city: 'Islamabad',
  urgency: 'scheduled',
};

test('AI agent maps wording the keyword engine misses onto catalog services', async (t) => {
  const keyword = pricing.referenceEstimate(faucetRequest);
  assert.ok(!keyword.matchedServices.includes('Tap Installation'), 'keyword engine cannot link "faucet" to taps');

  const tapId = rateId('Tap Installation');
  const calls = withAi(t, {
    analysisMode: 'gemini_hybrid',
    summary: 'Fix two dripping bathroom taps, one behind a cabinet.',
    matchedServiceIds: [tapId],
    quantity: 2,
    complexity: 'complex',
    complexityReasons: ['One tap is behind a vanity cabinet'],
    missingDetails: ['Are these mixer taps?'],
    serviceMatches: [],
    comparableJobs: [],
  });
  const estimate = await pricing.estimatePrice(faucetRequest);

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/v1\/pricing\/analyze$/);
  assert.ok(calls[0].body.catalog.every((item) => item.id.startsWith('rate-')));
  assert.ok(calls[0].body.catalog.some((item) => item.id === tapId && item.serviceType === 'Tap Installation'));
  assert.equal(estimate.analysisMode, 'gemini_hybrid');
  assert.equal(estimate.quantity, 2);
  assert.equal(estimate.complexity, 'complex');
  assert.deepEqual(estimate.missingDetails, ['Are these mixer taps?']);
  assert.match(estimate.summary, /AI analysis of your request/);
  // Tap Installation is Rs 600–1,600 per piece: x2 items x1.2 complexity.
  assert.deepEqual([estimate.min, estimate.max], [1500, 4000]);
  const keys = estimate.drivers.map((driver) => driver.key);
  assert.deepEqual(keys, ['ai_scope', 'service', 'quantity', 'complexity']);
  assert.match(estimate.drivers[1].detail, /Identified by AI/);
  assert.match(estimate.drivers[2].detail, /AI found the item count/);
});

test('an explicit form quantity overrides the AI-detected quantity', async (t) => {
  withAi(t, { summary: '', matchedServiceIds: [rateId('Tap Installation')], quantity: 5, complexity: 'standard', comparableJobs: [] });
  const estimate = await pricing.estimatePrice({ ...faucetRequest, quantity: 2 });
  assert.equal(estimate.quantity, 2);
});

test('AI-retrieved comparable jobs drive the historical range', () => {
  const unrelatedWords = [3000, 3500, 4000].map((amount, index) => acceptedJob(amount, undefined, {
    _id: `job-${index}`, title: 'Bathroom faucet', description: 'Drip fix', location: { city: 'Karachi' },
  }));
  const ai = { comparableJobs: unrelatedWords.map((job) => ({ id: job._id, similarity: 0.9 })) };
  const history = pricing.historicalEstimate(request, unrelatedWords, ai);
  assert.equal(history.scope, 'semantic');
  assert.equal(history.count, 3);
});

test('AI outages fall back to keyword matching without failing the estimate', async (t) => {
  withAi(t, { detail: 'Gemini pricing analysis failed' }, { ok: false, status: 503 });
  t.mock.method(console, 'warn', () => {});
  const estimate = await pricing.estimatePrice(request);
  assert.equal(estimate.analysisMode, 'keyword');
  assert.ok(estimate.max > 0);
  assert.ok(!estimate.drivers.some((driver) => driver.key === 'ai_scope'));
});

test('AI analyses are cached so retyping the same request does not call Gemini again', async (t) => {
  const calls = withAi(t, { summary: 'x', matchedServiceIds: [], quantity: 0, complexity: 'standard', comparableJobs: [] });
  await pricing.estimatePrice(request);
  await pricing.estimatePrice(request);
  assert.equal(calls.length, 1);
});

test('AI add-on services are summed on top of the primary service', async (t) => {
  withAi(t, {
    summary: 'Replace commode and fix a leaking pipe behind it.',
    matchedServiceIds: [rateId('Commode Installation')],
    addOnServiceIds: [rateId('Pipe Leak Repair')],
    quantity: 0,
    complexity: 'standard',
    comparableJobs: [],
  });
  const estimate = await pricing.estimatePrice({ ...request, title: 'Commode replacement', description: 'Replace commode and fix the pipe leak behind it.' });
  // Commode Rs 1,800–4,500 + Pipe Leak Repair Rs 1,000–3,500.
  assert.deepEqual([estimate.min, estimate.max], [3000, 8000]);
  assert.ok(estimate.drivers.some((driver) => driver.key === 'add_ons' && /Pipe Leak Repair/.test(driver.label)));
});
