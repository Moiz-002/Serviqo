// Shared harness for end-to-end suites. Each suite boots the real Express app
// (with Socket.IO) on an ephemeral port against a real MongoDB and talks to it
// over HTTP exactly like the web and Flutter clients do.
//
// Database selection, in order:
//   1. E2E_MONGODB_URI (its database name must contain "e2e" or "test"; the
//      database is dropped when the suite finishes)
//   2. mongodb-memory-server, if installed
// Suites are skipped when neither is available.

const http = require('http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'serviqo-e2e-secret';
process.env.WHATSAPP_OTP_ENABLED = 'false';
process.env.RATE_LIMIT_DISABLED = process.env.RATE_LIMIT_DISABLED || 'true';

const mongoose = require('mongoose');
const { app } = require('../app');
const User = require('../models/User');
const { createToken } = require('../services/auth');
const configureSocketServer = require('../services/socket');

async function resolveDatabase(name) {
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
  return { uri: server.getUri(name), stop: () => server.stop() };
}

function createHarness(dbName) {
  const state = { baseUrl: '', origin: '', skipReason: '', server: null, database: null, phoneCounter: 0 };

  state.start = async () => {
    state.database = await resolveDatabase(dbName);
    if (!state.database) {
      state.skipReason = 'Set E2E_MONGODB_URI or install mongodb-memory-server to run E2E tests';
      return;
    }
    await mongoose.connect(state.database.uri);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
    state.server = http.createServer(app);
    configureSocketServer(state.server, ['http://localhost:3000']);
    await new Promise((resolve) => state.server.listen(0, '127.0.0.1', resolve));
    state.origin = `http://127.0.0.1:${state.server.address().port}`;
    state.baseUrl = `${state.origin}/api`;
  };

  state.stop = async () => {
    if (state.server) {
      state.server.closeAllConnections?.();
      await new Promise((resolve) => state.server.close(resolve));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (state.database) await state.database.stop();
  };

  // JSON-first HTTP client. `form` sends multipart/form-data (values may be
  // Blobs), `raw` sends a body as-is, `headers` adds request headers.
  state.api = async (path, { token, method = 'GET', body, form, raw, headers: extra = {} } = {}) => {
    const headers = { ...extra };
    if (token) headers.authorization = `Bearer ${token}`;
    let payload;
    if (form) {
      payload = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (value && typeof value === 'object' && value.blob) payload.append(key, value.blob, value.filename);
        else payload.append(key, String(value));
      });
    } else if (raw !== undefined) {
      payload = raw;
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${state.baseUrl}${path}`, { method, headers, body: payload });
    const contentType = res.headers.get('content-type') || '';
    let parsed = null;
    if (contentType.includes('application/json')) parsed = await res.json();
    else if (contentType.startsWith('audio/')) parsed = Buffer.from(await res.arrayBuffer());
    else {
      const text = await res.text();
      parsed = text;
    }
    return { status: res.status, body: parsed, headers: res.headers };
  };

  state.createUser = async (role, extra = {}) => {
    state.phoneCounter += 1;
    const user = await User.create({
      name: `E2E ${role} ${state.phoneCounter}`,
      phone: `+92301${String(1000000 + state.phoneCounter)}`,
      password: 'hashed-not-used',
      role,
      isVerified: true,
      isActive: true,
      ...(role === 'worker' ? { cnicVerified: true, serviceCategory: 'Plumbing', city: 'Lahore' } : {}),
      ...extra,
    });
    return { user, token: createToken(user) };
  };

  return state;
}

// Minimal stand-in for the Python AI service: records requests and answers
// with whatever the test's handler returns for each path.
async function startStubAiService(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {};
      requests.push({ url: req.url, authorization: req.headers.authorization, body });
      try {
        const { status = 200, json } = await handler(req.url, body, requests);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      } catch (error) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ detail: error.message }));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    requests,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { createHarness, startStubAiService };
