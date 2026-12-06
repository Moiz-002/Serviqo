const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const User = require('../models/User');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const bidController = require('../controllers/bid');

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

// Module 4 (enhanced): inDrive-style two-sided price negotiation on a bid.
test('bid negotiation: counter both ways, turn enforcement, and hire at agreed price', async (t) => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());
  await mongoose.connect(mongo.getUri());
  t.after(() => mongoose.disconnect());

  const customer = await User.create({ name: 'Cust', phone: '03001112200', password: 'x'.repeat(60), role: 'customer' });
  const worker = await User.create({ name: 'Work', phone: '03001112201', password: 'x'.repeat(60), role: 'worker' });
  const job = await Job.create({
    title: 'Fix AC', description: 'AC not cooling, needs gas refill and service.',
    category: 'AC & HVAC', budgetRange: '3,000 - 6,000 PKR', urgency: 'today',
    location: { city: 'Lahore', area: 'DHA' }, customer: customer._id, status: 'open',
    pricingEstimate: { min: 3500, max: 5000, modelVersion: 'test' },
  });
  const bid = await Bid.create({
    job: job._id, worker: worker._id, amount: 6000, proposal: 'I will refill gas and service it.',
    negotiatedAmount: 6000, negotiations: [{ by: 'worker', amount: 6000 }],
  });

  // Customer counters the worker's 6000 bid down to 4000; the fair band comes
  // from the job's pricing estimate.
  const counter1 = response();
  await bidController.counterBid(
    { params: { bidId: String(bid._id) }, user: { _id: customer._id, role: 'customer' }, body: { amount: 4000 } },
    counter1,
  );
  assert.equal(counter1.statusCode, 200);
  assert.deepEqual(counter1.body.fairBand, { min: 3500, max: 5000, source: 'ai' });
  assert.equal((await Bid.findById(bid._id)).status, 'countered');

  // The customer cannot counter again - it is the worker's turn.
  const outOfTurn = response();
  await bidController.counterBid(
    { params: { bidId: String(bid._id) }, user: { _id: customer._id, role: 'customer' }, body: { amount: 3800 } },
    outOfTurn,
  );
  assert.equal(outOfTurn.statusCode, 409);

  // Worker counters back to 4500.
  const counter2 = response();
  await bidController.counterBid(
    { params: { bidId: String(bid._id) }, user: { _id: worker._id, role: 'worker' }, body: { amount: 4500 } },
    counter2,
  );
  assert.equal(counter2.statusCode, 200);

  // Customer accepts the worker's 4500 counter -> job is hired at 4500.
  const accept = response();
  await bidController.acceptBid(
    { params: { bidId: String(bid._id) }, user: { _id: customer._id, role: 'customer' } },
    accept,
  );
  assert.equal(accept.statusCode, 200);
  const finalBid = await Bid.findById(bid._id);
  const finalJob = await Job.findById(job._id);
  assert.equal(finalBid.status, 'accepted');
  assert.equal(finalBid.amount, 4500, 'the negotiated price is what gets charged');
  assert.equal(finalJob.status, 'active');
  assert.equal(String(finalJob.assignedWorker), String(worker._id));
  assert.equal(finalBid.negotiations.length, 3, 'full negotiation history is kept');
});

test('bid negotiation: worker accepts a customer counter to close the deal', async (t) => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());
  await mongoose.connect(mongo.getUri());
  t.after(() => mongoose.disconnect());

  const customer = await User.create({ name: 'C2', phone: '03002220000', password: 'x'.repeat(60), role: 'customer' });
  const worker = await User.create({ name: 'W2', phone: '03002220001', password: 'x'.repeat(60), role: 'worker' });
  const job = await Job.create({
    title: 'Paint room', description: 'Paint a bedroom in a light colour, one coat.',
    category: 'Painting', budgetRange: '5,000 - 9,000 PKR', urgency: 'flexible',
    location: { city: 'Lahore', area: 'Model Town' }, customer: customer._id, status: 'open',
  });
  const bid = await Bid.create({
    job: job._id, worker: worker._id, amount: 9000, proposal: 'I will paint it in one day.',
    negotiatedAmount: 9000, negotiations: [{ by: 'worker', amount: 9000 }],
  });

  // Customer counters to 7000.
  const counter = response();
  await bidController.counterBid(
    { params: { bidId: String(bid._id) }, user: { _id: customer._id, role: 'customer' }, body: { amount: 7000 } },
    counter,
  );
  assert.equal(counter.statusCode, 200);
  // Fair band falls back to the budget range when there is no AI estimate.
  assert.deepEqual(counter.body.fairBand, { min: 5000, max: 9000, source: 'budget' });

  // Worker accepts the customer's counter -> hired at 7000.
  const accept = response();
  await bidController.acceptCounter(
    { params: { bidId: String(bid._id) }, user: { _id: worker._id, role: 'worker' } },
    accept,
  );
  assert.equal(accept.statusCode, 200);
  const finalBid = await Bid.findById(bid._id);
  assert.equal(finalBid.status, 'accepted');
  assert.equal(finalBid.amount, 7000);
  assert.equal((await Job.findById(job._id)).status, 'active');
});
