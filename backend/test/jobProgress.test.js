const test = require('node:test');
const assert = require('node:assert/strict');
const Job = require('../models/Job');
const realtime = require('../services/realtime');
const jobController = require('../controllers/job');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

const WORKER = '64b000000000000000000002';
const CUSTOMER = '64b000000000000000000001';
const baseJob = { _id: '64b0000000000000000000aa', title: 'Fix geyser', status: 'active', customer: CUSTOMER, assignedWorker: WORKER };

function stubFind(job) {
  Job.findById = () => ({ select: async () => job });
}

test('progress requires a known step', async () => {
  const res = response();
  await jobController.updateJobProgress({ params: { jobId: baseJob._id }, body: { step: 'teleported' }, user: { _id: WORKER } }, res);
  assert.equal(res.statusCode, 400);
});

test('only the hired worker can update progress', async () => {
  stubFind({ ...baseJob });
  const res = response();
  await jobController.updateJobProgress({ params: { jobId: baseJob._id }, body: { step: 'on_the_way' }, user: { _id: '64b0000000000000000000ff' } }, res);
  assert.equal(res.statusCode, 403);
});

test('progress only applies to active jobs', async () => {
  stubFind({ ...baseJob, status: 'completed' });
  const res = response();
  await jobController.updateJobProgress({ params: { jobId: baseJob._id }, body: { step: 'arrived' }, user: { _id: WORKER } }, res);
  assert.equal(res.statusCode, 400);
});

test('progress cannot move backwards', async () => {
  stubFind({ ...baseJob, progress: 'started' });
  const res = response();
  await jobController.updateJobProgress({ params: { jobId: baseJob._id }, body: { step: 'arrived' }, user: { _id: WORKER } }, res);
  assert.equal(res.statusCode, 409);
});

test('a forward step is saved atomically from an earlier step only', async () => {
  stubFind({ ...baseJob, progress: 'on_the_way' });
  let filter;
  Job.findOneAndUpdate = (f) => {
    filter = f;
    return { select: async () => ({ progress: 'arrived', progressHistory: [{ step: 'arrived', at: new Date() }] }) };
  };
  const notified = [];
  const originalNotify = realtime.notifySafely;
  realtime.notifySafely = async (to, values) => { notified.push({ to, values }); };
  try {
    const res = response();
    await jobController.updateJobProgress({ params: { jobId: baseJob._id }, body: { step: 'arrived' }, user: { _id: WORKER, name: 'Aslam' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.progress, 'arrived');
    assert.ok(filter.progress.$in.includes('on_the_way'));
    assert.ok(!filter.progress.$in.includes('arrived'));
  } finally {
    realtime.notifySafely = originalNotify;
  }
});
