const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const User = require('../models/User');
const Notification = require('../models/Notification');
const adminController = require('../controllers/admin');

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

// Regression test for the verification role guard. approveVerification and
// rejectVerification filter on `{ _id, role: 'worker' }`; this exercises the
// real database query to prove the guard is honored (findByIdAndUpdate would
// silently drop the role condition and verify a non-worker account).
test('admin verification actions only touch worker accounts', async (t) => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());
  await mongoose.connect(mongo.getUri());
  t.after(() => mongoose.disconnect());

  const worker = await User.create({
    name: 'Worker', phone: '03001112233', password: 'x'.repeat(60),
    role: 'worker', cnicFront: 'serviqo/cnic/front',
  });
  const customer = await User.create({
    name: 'Customer', phone: '03004445566', password: 'x'.repeat(60),
    role: 'customer',
  });

  // Approving a worker succeeds and records a notification.
  const approveRes = response();
  await adminController.approveVerification({ params: { userId: String(worker._id) } }, approveRes);
  assert.equal(approveRes.statusCode, 200);
  assert.equal((await User.findById(worker._id)).cnicVerified, true);

  // Approving a non-worker must not verify them.
  const wrongRoleRes = response();
  await adminController.approveVerification({ params: { userId: String(customer._id) } }, wrongRoleRes);
  assert.equal(wrongRoleRes.statusCode, 404);
  assert.equal(wrongRoleRes.body.error, 'Worker not found');
  assert.notEqual((await User.findById(customer._id)).cnicVerified, true);

  // Rejecting a non-worker is likewise refused.
  const rejectRes = response();
  await adminController.rejectVerification(
    { params: { userId: String(customer._id) }, body: { reason: 'Documents unreadable' } },
    rejectRes,
  );
  assert.equal(rejectRes.statusCode, 404);
  assert.equal((await User.findById(customer._id)).cnicRejectionReason, undefined);

  // The worker (and only the worker) received a verification notification.
  const notifications = await Notification.find({ type: 'worker_verification' });
  assert.equal(notifications.length, 1);
  assert.equal(String(notifications[0].recipient), String(worker._id));
});
