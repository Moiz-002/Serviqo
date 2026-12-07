const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const User = require('../models/User');

test('push delivery stringifies data and removes invalid registration tokens', async (t) => {
  const originalBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  const originalCredentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = Buffer.from('{"project_id":"test"}').toString('base64');
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  t.after(() => {
    if (originalBase64 === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    else process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = originalBase64;
    if (originalCredentialsPath === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    else process.env.GOOGLE_APPLICATION_CREDENTIALS = originalCredentialsPath;
  });

  const sentPayloads = [];
  const messaging = {
    sendEachForMulticast: async (payload) => {
      sentPayloads.push(payload);
      return {
        successCount: 1,
        failureCount: 2,
        responses: [
          { success: true },
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
          { success: false, error: { code: 'messaging/invalid-argument' } },
        ],
      };
    },
  };
  const fakeAdmin = {
    apps: [],
    credential: { cert: (serviceAccount) => ({ serviceAccount }) },
    initializeApp: () => ({ name: 'test-app' }),
    messaging: () => messaging,
  };
  const originalLoad = Module._load;
  t.mock.method(Module, '_load', function load(request, parent, isMain) {
    if (request === 'firebase-admin') return fakeAdmin;
    return originalLoad.call(this, request, parent, isMain);
  });
  const push = require('../services/push');

  t.mock.method(User, 'find', () => ({
    select: async () => [
      { _id: 'user-1', fcmTokens: [{ token: 'active-token' }, { token: 'dead-token' }] },
      { _id: 'user-2', fcmTokens: [{ token: 'active-token' }, { token: 'retained-token' }] },
    ],
  }));
  const updates = t.mock.method(User, 'updateMany', async (...args) => args);
  const result = await push.sendPushToUsers(['user-1', 'user-2', 'user-1'], {
    title: 'Hello',
    body: 'Test push',
    data: { type: 'message', count: 3, omitted: null, nested: { id: 4 } },
  });

  assert.deepEqual(result, { sent: 1, failed: 2 });
  assert.deepEqual(sentPayloads[0].tokens, ['active-token', 'dead-token', 'retained-token']);
  assert.deepEqual(sentPayloads[0].data, {
    type: 'message',
    count: '3',
    nested: '{"id":4}',
  });
  assert.equal(sentPayloads[0].notification.title, 'Hello');
  // Branded: Serviqo logo icon tinted brand green, on the high-importance channel.
  assert.deepEqual(sentPayloads[0].android.notification, {
    sound: 'default',
    channelId: 'serviqo_default',
    icon: 'ic_stat_serviqo',
    color: '#0E4B35',
  });
  assert.equal(updates.mock.calls.length, 1);
  assert.deepEqual(updates.mock.calls[0].arguments[1].$pull.fcmTokens.token.$in, ['dead-token']);
});

test('device token registration moves tokens between accounts and keeps the latest ten', async (t) => {
  const originalBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = Buffer.from('{"project_id":"test"}').toString('base64');
  t.after(() => {
    if (originalBase64 === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    else process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = originalBase64;
  });

  const fakeAdmin = {
    apps: [],
    credential: { cert: () => ({}) },
    initializeApp: () => ({ name: 'test-app' }),
    messaging: () => ({ sendEachForMulticast: async () => ({}) }),
  };
  const originalLoad = Module._load;
  t.mock.method(Module, '_load', function load(request, parent, isMain) {
    if (request === 'firebase-admin') return fakeAdmin;
    return originalLoad.call(this, request, parent, isMain);
  });
  const push = require('../services/push');
  const updateMany = t.mock.method(User, 'updateMany', async () => ({}));
  const updateOne = t.mock.method(User, 'updateOne', async () => ({}));

  await push.registerDeviceToken('user-id', 'device-token-value-123456', 'ios');

  assert.equal(updateMany.mock.calls.length, 1);
  assert.deepEqual(updateMany.mock.calls[0].arguments[0], {
    _id: { $ne: 'user-id' },
    fcmTokens: { $elemMatch: { token: 'device-token-value-123456' } },
  });
  assert.equal(updateOne.mock.calls.length, 1);
  const [append, limit] = updateOne.mock.calls[0].arguments[1][0].$set.fcmTokens.$slice;
  const [existing, incoming] = append.$concatArrays;
  assert.equal(limit, -10);
  assert.deepEqual(existing.$filter.cond, {
    $ne: ['$$this.token', { $literal: 'device-token-value-123456' }],
  });
  assert.equal(incoming.$literal[0].platform, 'ios');
  assert.equal(incoming.$literal[0].token, 'device-token-value-123456');
});

test('push functions are safe no-ops without Firebase credentials', async (t) => {
  for (const name of ['FIREBASE_SERVICE_ACCOUNT_BASE64', 'GOOGLE_APPLICATION_CREDENTIALS']) {
    const value = process.env[name];
    delete process.env[name];
    if (value !== undefined) t.after(() => { process.env[name] = value; });
  }
  const modulePath = require.resolve('../services/push');
  const previous = require.cache[modulePath];
  delete require.cache[modulePath];
  t.after(() => { require.cache[modulePath] = previous; });

  const warn = t.mock.method(console, 'warn', () => {});
  const push = require('../services/push');
  assert.deepEqual(await push.sendPushToUsers(['user'], { title: 'Hi' }), {
    sent: 0, failed: 0,
  });
  assert.equal(await push.registerDeviceToken('user', 'device-token-value-123456'), false);
  await push.removeDeviceToken('user', 'device-token-value-123456');
  push.pushSafely(['user'], { title: 'Hi' });
  assert.equal(warn.mock.calls.length, 1);
});
