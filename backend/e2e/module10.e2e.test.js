// End-to-end test for Module 10 (Pricing Advisor). It boots the real Express
// app on an ephemeral port against a real MongoDB and drives the full
// customer -> worker -> admin lifecycle over HTTP.
//
// Database selection, in order:
//   1. E2E_MONGODB_URI (its database name must contain "e2e" or "test"; the
//      database is dropped when the suite finishes)
//   2. mongodb-memory-server, if installed
// The suite is skipped when neither is available.
//
// Run with: npm run test:e2e

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'serviqo-e2e-secret';
process.env.WHATSAPP_OTP_ENABLED = 'false';
// The lifecycle below runs the deterministic keyword engine; the final test
// switches on the AI agent against a stand-in AI service.
process.env.PRICING_AI_ENABLED = 'false';

const mongoose = require('mongoose');
const { app } = require('../app');
const User = require('../models/User');
const { createToken } = require('../services/auth');
const { MODEL_VERSION } = require('../services/pricing');

async function resolveDatabase() {
  if (process.env.E2E_MONGODB_URI) {
    const uri = process.env.E2E_MONGODB_URI;
    const dbName = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.slice(1);
    if (!/e2e|test/i.test(dbName)) {
      throw new Error(`Refusing to run E2E tests against database "${dbName}". Use a name containing "e2e" or "test".`);
    }
    return { uri, stop: async () => {} };
  }
  let MongoMemoryServer;
  try {
    ({ MongoMemoryServer } = require('mongodb-memory-server'));
  } catch {
    return null;
  }
  const server = await MongoMemoryServer.create();
  return { uri: server.getUri('serviqo_e2e'), stop: () => server.stop() };
}

let database;
let server;
let baseUrl;
let skipReason;

test.before(async () => {
  database = await resolveDatabase();
  if (!database) {
    skipReason = 'Set E2E_MONGODB_URI or install mongodb-memory-server to run E2E tests';
    return;
  }
  await mongoose.connect(database.uri);
  await mongoose.connection.dropDatabase();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  if (database) await database.stop();
});

async function api(path, { token, method = 'GET', body, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = new FormData();
    Object.entries(form).forEach(([key, value]) => payload.append(key, String(value)));
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let phoneCounter = 0;
async function createUser(role, extra = {}) {
  phoneCounter += 1;
  const user = await User.create({
    name: `E2E ${role} ${phoneCounter}`,
    phone: `+92300${String(1000000 + phoneCounter)}`,
    password: 'hashed-not-used',
    role,
    isVerified: true,
    isActive: true,
    ...(role === 'worker' ? { cnicVerified: true, serviceCategory: 'Plumbing', city: 'Islamabad' } : {}),
    ...extra,
  });
  return { user, token: createToken(user) };
}

const tapJob = {
  title: 'Repair leaking kitchen tap',
  description: 'The kitchen tap has been leaking continuously and needs a professional repair.',
  category: 'Plumbing',
  city: 'Islamabad',
  area: 'F-10',
  urgency: 'scheduled',
  budgetRange: '500 - 2,000 PKR',
};

async function postJob(token, overrides = {}) {
  const res = await api('/jobs', { token, method: 'POST', form: { ...tapJob, ...overrides } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.job;
}

async function hire(customerToken, job, workerToken, amount) {
  const bid = await api('/bids', {
    token: workerToken,
    method: 'POST',
    body: { jobId: job._id, amount, proposal: 'I will replace the cartridge and reseal the tap.', estimatedDays: 1 },
  });
  assert.equal(bid.status, 201, JSON.stringify(bid.body));
  const accepted = await api(`/bids/${bid.body.bid._id}/accept`, { token: customerToken, method: 'PUT' });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  return bid.body.bid;
}

test('Module 10 pricing advisor end-to-end', async (t) => {
  if (skipReason) {
    t.skip(skipReason);
    return;
  }

  const customer = await createUser('customer');
  const otherCustomer = await createUser('customer');
  const workers = await Promise.all(Array.from({ length: 6 }, () => createUser('worker')));
  const adminToken = createToken({ _id: new mongoose.Types.ObjectId(), phone: 'admin', role: 'admin' });
  let firstEstimate;
  let firstJob;

  await t.test('estimate endpoint enforces authentication and the customer role', async () => {
    assert.equal((await api('/pricing/estimate', { method: 'POST', body: tapJob })).status, 401);
    assert.equal((await api('/pricing/estimate', { token: workers[0].token, method: 'POST', body: tapJob })).status, 403);
    const invalid = await api('/pricing/estimate', { token: customer.token, method: 'POST', body: { ...tapJob, quantity: 0 } });
    assert.equal(invalid.status, 400);
  });

  await t.test('customer receives an explained reference estimate for a draft request (FE-1, FE-2, FE-4)', async () => {
    const res = await api('/pricing/estimate', { token: customer.token, method: 'POST', body: tapJob });
    assert.equal(res.status, 200);
    firstEstimate = res.body.estimate;
    assert.equal(firstEstimate.currency, 'PKR');
    assert.equal(firstEstimate.source, 'reference');
    assert.ok(firstEstimate.min > 0 && firstEstimate.max > firstEstimate.min);
    assert.ok(firstEstimate.drivers.some((driver) => driver.key === 'service'));
    assert.match(firstEstimate.summary, /local market reference rates/);
  });

  await t.test('posting a job stores the estimate snapshot (FE-3)', async () => {
    firstJob = await postJob(customer.token, { quantity: 1 });
    assert.equal(firstJob.pricingEstimate.min, firstEstimate.min);
    assert.equal(firstJob.pricingEstimate.max, firstEstimate.max);
    assert.equal(firstJob.pricingEstimate.modelVersion, MODEL_VERSION);
    assert.ok(firstJob.pricingEstimate.drivers.length > 0);
  });

  await t.test('estimate is visible to the owner but hidden from workers and public listings', async () => {
    const owner = await api(`/jobs/${firstJob._id}`, { token: customer.token });
    assert.equal(owner.body.job.pricingEstimate.max, firstEstimate.max);
    const worker = await api(`/jobs/${firstJob._id}`, { token: workers[0].token });
    assert.equal(worker.status, 200);
    assert.equal(worker.body.job.pricingEstimate, undefined);
    const publicJob = await api(`/jobs/public/${firstJob._id}`);
    assert.equal(publicJob.body.job.pricingEstimate, undefined);
    const workerList = await api('/jobs', { token: workers[0].token });
    const listed = workerList.body.jobs.find((job) => job._id === firstJob._id);
    assert.ok(listed);
    assert.equal(listed.pricingEstimate, undefined);
  });

  await t.test('editing urgency refreshes the saved estimate', async () => {
    const res = await api(`/jobs/${firstJob._id}`, { token: customer.token, method: 'PUT', body: { urgency: 'emergency' } });
    assert.equal(res.status, 200);
    assert.ok(res.body.job.pricingEstimate.max > firstEstimate.max);
    await api(`/jobs/${firstJob._id}`, { token: customer.token, method: 'PUT', body: { urgency: 'scheduled' } });
  });

  await t.test('customer feedback is recorded once per job and is owner-scoped', async () => {
    const other = await api(`/pricing/jobs/${firstJob._id}/feedback`, {
      token: otherCustomer.token, method: 'PUT', body: { rating: 'too_high' },
    });
    assert.equal(other.status, 404);
    const first = await api(`/pricing/jobs/${firstJob._id}/feedback`, {
      token: customer.token, method: 'PUT', body: { rating: 'too_high' },
    });
    assert.equal(first.status, 200);
    const changed = await api(`/pricing/jobs/${firstJob._id}/feedback`, {
      token: customer.token, method: 'PUT', body: { rating: 'too_low' },
    });
    assert.equal(changed.body.rating, 'too_low');
    const read = await api(`/pricing/jobs/${firstJob._id}/feedback`, { token: customer.token });
    assert.equal(read.body.rating, 'too_low');
  });

  await t.test('accepted bids feed back into future estimates (FE-5)', async () => {
    // Six similar jobs whose accepted bids land 40% above the estimate's maximum.
    const midpoint = (firstEstimate.min + firstEstimate.max) / 2;
    const agreed = Math.round(firstEstimate.max * 1.4);
    await hire(customer.token, firstJob, workers[0].token, agreed);
    for (const worker of workers.slice(1)) {
      const job = await postJob(customer.token);
      await hire(customer.token, job, worker.token, agreed);
    }

    const res = await api('/pricing/estimate', { token: customer.token, method: 'POST', body: tapJob });
    const estimate = res.body.estimate;
    assert.equal(estimate.source, 'hybrid');
    assert.equal(estimate.historicalJobCount, 6);
    assert.ok(estimate.drivers.some((driver) => driver.key === 'history'));
    assert.ok((estimate.min + estimate.max) / 2 > midpoint, 'estimate should move toward accepted prices');
    assert.ok(estimate.max > firstEstimate.max, `estimate ${estimate.min}-${estimate.max} should rise toward ${agreed}`);
  });

  await t.test('admin can monitor estimate accuracy; customers cannot', async () => {
    assert.equal((await api('/pricing/performance', { token: customer.token })).status, 403);
    const res = await api('/pricing/performance', { token: adminToken });
    assert.equal(res.status, 200);
    const { performance } = res.body;
    assert.equal(performance.evaluatedJobs, 6);
    assert.ok(performance.withinRangeRate < 100, 'accepted bids above range should lower the in-range rate');
    assert.deepEqual(performance.feedback, { too_low: 1, about_right: 0, too_high: 0 });
    const plumbing = performance.categories.find((row) => row.category === 'Plumbing');
    assert.ok(plumbing.calibrationFactor > 1);
  });

  await t.test('an unsupported category still posts with explicit fallback guidance', async () => {
    const job = await postJob(customer.token, { category: 'Astrology', title: 'Read my horoscope chart' });
    assert.equal(job.pricingEstimate.confidence, 'fallback');
    assert.equal(job.pricingEstimate.max, 0);
    const feedback = await api(`/pricing/jobs/${job._id}/feedback`, {
      token: customer.token, method: 'PUT', body: { rating: 'about_right' },
    });
    assert.equal(feedback.status, 400);
  });

  await t.test('AI agent analysis flows from the AI service into the saved estimate', async (tt) => {
    // A stand-in for the Python agent that answers like Gemini would.
    const aiRequests = [];
    let aiStatus = 200;
    const aiServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        const body = JSON.parse(raw);
        aiRequests.push({ url: req.url, authorization: req.headers.authorization, body });
        const tap = body.catalog.find((item) => item.serviceType === 'Tap Installation');
        res.writeHead(aiStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify(aiStatus !== 200 ? { detail: 'Gemini unavailable' } : {
          analysisMode: 'gemini_hybrid',
          summary: 'Replace three dripping bathroom taps.',
          matchedServiceIds: [tap.id],
          quantity: 3,
          complexity: 'standard',
          complexityReasons: [],
          missingDetails: ['Are the taps single-lever or mixer?'],
          serviceMatches: [],
          comparableJobs: body.comparables.map((job) => ({ id: job.id, similarity: 0.9 })),
        }));
      });
    });
    await new Promise((resolve) => aiServer.listen(0, '127.0.0.1', resolve));
    process.env.PRICING_AI_ENABLED = 'true';
    process.env.AI_SERVICE_URL = `http://127.0.0.1:${aiServer.address().port}`;
    process.env.AI_SERVICE_TOKEN = 'e2e-service-token';
    tt.after(async () => {
      process.env.PRICING_AI_ENABLED = 'false';
      delete process.env.AI_SERVICE_URL;
      delete process.env.AI_SERVICE_TOKEN;
      await new Promise((resolve) => aiServer.close(resolve));
    });

    const faucet = {
      ...tapJob,
      title: 'Bathroom faucets dripping',
      description: 'Three faucets in the bathroom keep dripping through the night.',
    };
    const job = await postJob(customer.token, faucet);
    const estimate = job.pricingEstimate;
    assert.equal(aiRequests.length, 1);
    assert.equal(aiRequests[0].url, '/v1/pricing/analyze');
    assert.equal(aiRequests[0].authorization, 'Bearer e2e-service-token');
    assert.equal(aiRequests[0].body.comparables.length, 6, 'accepted Plumbing jobs are offered for retrieval');
    assert.equal(estimate.analysisMode, 'gemini_hybrid');
    assert.equal(estimate.aiSummary, 'Replace three dripping bathroom taps.');
    assert.equal(estimate.quantity, 3);
    assert.deepEqual(estimate.missingDetails, ['Are the taps single-lever or mixer?']);
    assert.equal(estimate.source, 'hybrid');
    assert.ok(estimate.drivers.some((driver) => driver.key === 'ai_scope'));
    assert.match(estimate.drivers.find((driver) => driver.key === 'history').detail, /AI found most similar/);

    aiStatus = 503;
    const fallback = await api('/pricing/estimate', {
      token: customer.token, method: 'POST', body: { ...faucet, description: `${faucet.description} Urgent.` },
    });
    assert.equal(fallback.status, 200);
    assert.equal(fallback.body.estimate.analysisMode, 'keyword');
  });
});
