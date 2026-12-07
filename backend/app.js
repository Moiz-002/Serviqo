const express = require('express');
const http = require('http');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config();

const connectDatabase = require('./connection');
const authRouter = require('./routes/auth');
const userRouter = require('./routes/user');
const workersRouter = require('./routes/workers');
const workerRouter = require('./routes/worker');
const jobRouter = require('./routes/job');
const bidRouter = require('./routes/bid');
const messageRouter = require('./routes/message');
const reviewRouter = require('./routes/review');
const adminRouter = require('./routes/admin');
const disputeRouter = require('./routes/dispute');
const notificationRouter = require('./routes/notification');
const pricingRouter = require('./routes/pricing');
const assistantRouter = require('./routes/assistant');
const voiceRegistrationRouter = require('./routes/voiceRegistration');
const paymentRouter = require('./routes/payment');
const payoutRouter = require('./routes/payout');
const translateRouter = require('./routes/translate');
const { rateLimit } = require('./middlewares/rateLimit');
const { startWhatsAppOtp, getWhatsAppStatus } = require('./services/whatsapp');
const configureSocketServer = require('./services/socket');
const { initializePush } = require('./services/push');

const isProduction = process.env.NODE_ENV === 'production';
const app = express();
const defaultAllowedOrigins = [
  process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
  'https://serviqo-three.vercel.app',
];
const configuredAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOriginValues = configuredAllowedOrigins.length
  ? configuredAllowedOrigins
  : defaultAllowedOrigins;
const allowedOrigins = [...new Set(
  allowedOriginValues.map((origin) => origin.trim()).filter(Boolean)
)];

app.disable('x-powered-by');
// req.ip must be the real client (from X-Forwarded-For) so per-IP rate limits
// do not lump every user together behind nginx or a load balancer. By default
// only proxies on loopback or private networks are trusted, which public
// clients cannot spoof; set TRUST_PROXY for other topologies.
function trustProxySetting(value) {
  if (value === undefined || value === '') return 'loopback, linklocal, uniquelocal';
  if (value === 'true' || value === 'false') return value === 'true';
  return Number.isNaN(Number(value)) ? value : Number(value);
}
app.set('trust proxy', trustProxySetting(process.env.TRUST_PROXY));

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (isProduction) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Native mobile apps send no Origin header, so CORS never blocks them; it only
// restricts which websites may call the API with the user's cookies.
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Platform'],
  exposedHeaders: ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'],
}));

// The assistant transcription route accepts base64 audio and parses its own
// (larger) JSON body; everything else keeps a small limit.
const jsonParser = express.json({
  limit: process.env.JSON_BODY_LIMIT || '1mb',
  // Safepay signs the exact webhook bytes, so keep them for that route only.
  verify: (req, res, buf) => {
    if (req.originalUrl.startsWith('/api/payments/safepay/webhook')) req.rawBody = Buffer.from(buf);
  },
});
app.use((req, res, next) => (req.path === '/api/assistant/transcribe' ? next() : jsonParser(req, res, next)));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));

const { pushStatus } = require('./services/push');

function healthPayload() {
  const database = mongoose.connection.readyState === 1 ? 'up' : 'down';
  // push: 'disabled' means Firebase credentials are missing on this server,
  // so the mobile app cannot register for notifications.
  return { status: database === 'up' ? 'ok' : 'degraded', database, whatsapp: getWhatsAppStatus(), push: pushStatus(), uptime: Math.round(process.uptime()), time: new Date().toISOString() };
}
app.get(['/healthz', '/api/health'], (req, res) => {
  const payload = healthPayload();
  res.status(payload.database === 'up' ? 200 : 503).json(payload);
});

// Mobile carriers put many users behind one IP (CGNAT), so the strict limit
// is per IP *and* account; a looser per-IP cap still stops spraying.
function authAccountKey(req) {
  const body = req.body || {};
  const account = [body.identifier, body.phone, body.email, body.userId]
    .find((value) => typeof value === 'string' && value.trim()) || '';
  return `${req.ip}|${account.trim().toLowerCase().slice(0, 80)}`;
}
const authAccountLimit = rateLimit({
  keyPrefix: 'auth-account',
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_REQUESTS_PER_15_MIN) || 30,
  key: authAccountKey,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});
const authIpLimit = rateLimit({
  keyPrefix: 'auth-ip',
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_IP_REQUESTS_PER_15_MIN) || 300,
  message: 'Too many sign-in attempts from this network. Please try again later.',
});
['/login', '/admin-login', '/admin-login/verify-credentials', '/request-login-otp', '/verify-login-otp',
  '/verify-otp', '/resend-otp', '/signup', '/forgot-password', '/reset-password', '/create-admin']
  .forEach((route) => app.post(`/api/auth${route}`, authIpLimit, authAccountLimit));

// API responses are per-user and change constantly (notifications, chats,
// job status, payments). Never let a browser, CDN (Cloudflare in front of
// Render) or proxy cache them; a route may still set its own policy.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.vary('Cookie');
  res.vary('Authorization');
  next();
});

app.use('/api/auth', authRouter);
app.use('/api/user', userRouter);
app.use('/api/workers', workersRouter);
app.use('/api/worker', workerRouter);
app.use('/api/jobs', jobRouter);
app.use('/api/bids', bidRouter);
app.use('/api/messages', messageRouter);
app.use('/api/reviews', reviewRouter);
app.use('/api/admin', adminRouter);
app.use('/api/disputes', disputeRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/pricing', pricingRouter);
app.use('/api/assistant', assistantRouter);
app.use('/api/voice-registration', voiceRegistrationRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/payouts', payoutRouter);
app.use('/api/translate', translateRouter);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Every error leaves as JSON so web and Flutter clients can parse it the same
// way. Unexpected (5xx) details are logged, never sent in production.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = Number(err.status || err.statusCode) || 500;
  let message = err.message || 'Internal server error';
  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
  } else if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Request is too large';
  } else if (err.name === 'MulterError') {
    status = 400;
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid identifier';
  } else if (err.name === 'ValidationError' && err.errors) {
    status = 400;
  }
  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, err.stack || err.message);
    if (isProduction) message = 'Internal server error';
  }
  if (res.headersSent) return next(err);
  return res.status(status).json({ error: message });
});

function validateEnvironment() {
  const missing = ['JWT_SECRET', 'MONGODB_URI'].filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (isProduction && process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  if (!process.env.GEMINI_API_KEY) {
    console.warn('GEMINI_API_KEY is not set: AI features use their rule-based fallbacks.');
  }
}

async function startServer() {
  validateEnvironment();
  initializePush();
  await connectDatabase(process.env.MONGODB_URI);
  console.log('MongoDB connected');

  // Older builds put a TTL index on AssistantAction.expiresAt, which deleted
  // the audit trail; bring the collection's indexes in line with the schema.
  require('./models/AssistantAction').syncIndexes().catch((error) => {
    console.warn('AssistantAction index sync failed:', error.message);
  });

  startWhatsAppOtp().catch((err) => {
    console.error('WhatsApp OTP service failed to start:', err.message);
  });

  const PORT = process.env.PORT || 5000;
  const server = http.createServer(app);
  server.requestTimeout = 60_000;
  server.headersTimeout = 65_000;
  const io = configureSocketServer(server, allowedOrigins);

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    io.close();
    server.close(() => {
      mongoose.disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  return server.listen(PORT, () => {
    console.log(`Serviqo backend running on port ${PORT}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Backend startup failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer };
