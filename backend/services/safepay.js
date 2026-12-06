// Safepay (Pakistan) hosted checkout.
//
// Flow:
//   1. Server → POST /order/payments/v3/ (X-SFPY-MERCHANT-SECRET) with the
//      public API key, amount in paisa and currency → tracker token (track_…).
//   2. Server → POST /client/passport/v1/token → short-lived auth token (tbt).
//   3. Customer opens <checkout host>/embedded/?tracker&tbt&environment&source
//      &redirect_url&cancel_url and pays on Safepay's page (card, wallet), so
//      card data never touches Serviqo.
//   4. Safepay redirects to redirect_url?tracker=… and sends signed webhooks
//      (X-SFPY-SIGNATURE = HMAC-SHA512 of the raw body, webhook shared secret).
//   5. The result is always confirmed server-side with
//      GET /reporter/api/v1/payments/{tracker}: state TRACKER_ENDED = paid.
//
// The sandbox (sandbox.api.getsafepay.com) runs the real checkout with test
// cards and records every transaction in the sandbox dashboard; no money moves.
// Keys come only from the environment and never reach a client.

const crypto = require('crypto');

const HOSTS = {
  sandbox: { api: 'https://sandbox.api.getsafepay.com', checkout: 'https://sandbox.api.getsafepay.com' },
  production: { api: 'https://api.getsafepay.com', checkout: 'https://getsafepay.com' },
};
const PAID_STATES = new Set(['TRACKER_ENDED']);

function getConfig(env = process.env) {
  const environment = env.SAFEPAY_ENV === 'production' ? 'production' : 'sandbox';
  return {
    environment,
    apiBase: (env.SAFEPAY_API_BASE_URL || HOSTS[environment].api).replace(/\/+$/, ''),
    checkoutBase: (env.SAFEPAY_CHECKOUT_BASE_URL || HOSTS[environment].checkout).replace(/\/+$/, ''),
    apiKey: (env.SAFEPAY_API_KEY || '').trim(),
    secretKey: (env.SAFEPAY_SECRET_KEY || '').trim(),
    webhookSecret: (env.SAFEPAY_WEBHOOK_SECRET || '').trim(),
    intent: (env.SAFEPAY_INTENT || 'CYBERSOURCE').trim(),
    currency: 'PKR',
    timeoutMs: Number(env.SAFEPAY_TIMEOUT_MS) || 20_000,
  };
}

function isConfigured(config = getConfig()) {
  return Boolean(config.apiKey && config.secretKey);
}

/** Public, non-secret status for clients. */
function publicStatus(config = getConfig()) {
  return { gateway: 'safepay', enabled: isConfigured(config), environment: config.environment };
}

/** PKR → paisa (Safepay amounts are in the lowest denomination). */
function toMinor(amount) {
  const value = Math.round(Number(amount) * 100);
  if (!Number.isInteger(value) || value <= 0) throw new Error('Invalid payment amount');
  return value;
}

class SafepayError extends Error {
  constructor(message, { status = 502 } = {}) {
    super(message);
    this.name = 'SafepayError';
    this.status = status;
  }
}

async function call(path, { method = 'GET', body, config, fetchImpl = fetch }) {
  if (!isConfigured(config)) throw new SafepayError('Safepay is not configured', { status: 503 });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let response;
  try {
    response = await fetchImpl(`${config.apiBase}${path}`, {
      method,
      headers: {
        'X-SFPY-MERCHANT-SECRET': config.secretKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    throw new SafepayError(error.name === 'AbortError'
      ? 'Safepay did not respond in time. Please try again.'
      : 'Could not reach Safepay. Please try again.');
  } finally {
    clearTimeout(timer);
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) {
    const detail = data?.status?.errors?.join?.(', ') || data?.message || `HTTP ${response.status}`;
    // Logged for the operator; never includes keys.
    console.warn(`[safepay] ${method} ${path} failed:`, detail);
    throw new SafepayError('Safepay could not process this request. Please try again later.');
  }
  return data;
}

/** Creates a payment session; returns the tracker token (track_…). */
async function createTracker({ amount, orderId }, { config = getConfig(), fetchImpl } = {}) {
  const data = await call('/order/payments/v3/', {
    method: 'POST',
    config,
    fetchImpl,
    body: {
      merchant_api_key: config.apiKey,
      intent: config.intent,
      mode: 'payment',
      currency: config.currency,
      amount: toMinor(amount),
      metadata: { order_id: orderId },
    },
  });
  const token = data?.data?.tracker?.token;
  if (!token) throw new SafepayError('Safepay did not return a payment session.');
  return String(token);
}

/** Short-lived checkout auth token (about an hour); cached per process. */
let passportCache = { token: null, expires: 0, key: '' };
async function passportToken({ config = getConfig(), fetchImpl, now = Date.now() } = {}) {
  if (passportCache.token && passportCache.key === config.secretKey && passportCache.expires > now) {
    return passportCache.token;
  }
  const data = await call('/client/passport/v1/token', { method: 'POST', config, fetchImpl });
  const token = typeof data?.data === 'string' ? data.data : data?.data?.token;
  if (!token) throw new SafepayError('Safepay did not return a checkout token.');
  // Valid ~60 minutes; refresh with a 10-minute margin.
  passportCache = { token, expires: now + 50 * 60 * 1000, key: config.secretKey };
  return token;
}

function checkoutUrl({ tracker, tbt, redirectUrl, cancelUrl, orderId }, config = getConfig()) {
  const query = new URLSearchParams({
    environment: config.environment,
    tracker,
    tbt,
    source: 'hosted',
    redirect_url: redirectUrl,
    cancel_url: cancelUrl,
  });
  if (orderId) query.set('order_id', orderId);
  return `${config.checkoutBase}/embedded/?${query}`;
}

// Finds the first value for any of `keys` anywhere in a nested object.
function findDeep(value, keys, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return undefined;
  for (const key of keys) {
    if (typeof value[key] === 'string' && value[key]) return value[key];
  }
  for (const child of Object.values(value)) {
    const found = findDeep(child, keys, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/**
 * Server-side source of truth for a payment. The reporter API returns the
 * tracker's fields directly under `data` (state, purchase_totals, charge,
 * payment_method_kind…); older SDK examples nest them in `data.tracker`, so
 * both shapes are accepted.
 */
async function fetchTracker(tracker, { config = getConfig(), fetchImpl } = {}) {
  const body = await call(`/reporter/api/v1/payments/${encodeURIComponent(tracker)}`, { config, fetchImpl });
  const data = body?.data || {};
  const t = data.tracker && typeof data.tracker === 'object' ? data.tracker : data;
  const quote = t.purchase_totals?.quote_amount || data.charge?.amount || {};
  const brand = findDeep(data.charge, ['card_type', 'scheme', 'brand'])
    || findDeep(data.action, ['card_type', 'kind']);
  const lastFour = findDeep(data.charge, ['last_four', 'last4'])
    || findDeep(data.action, ['last_four', 'last4']);
  const kind = data.payment_method_kind || t.payment_method_kind || '';
  const label = brand || (kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : '');
  return {
    tracker: (typeof t.token === 'string' && t.token) || tracker,
    state: t.state || '',
    paid: PAID_STATES.has(t.state),
    // Paisa → PKR (null when Safepay omits it).
    amount: Number.isFinite(Number(quote.amount)) ? Number(quote.amount) / 100 : null,
    currency: quote.currency || null,
    paymentName: [label, lastFour ? `•••• ${lastFour}` : ''].filter(Boolean).join(' ').trim(),
  };
}

/** Verifies X-SFPY-SIGNATURE: HMAC-SHA512 (hex) of the raw request body. */
function verifyWebhook(rawBody, signature, config = getConfig()) {
  if (!config.webhookSecret || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha512', config.webhookSecret).update(rawBody).digest('hex');
  const received = String(signature).trim().toLowerCase();
  return expected.length === received.length
    && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const PAGE_CSS = `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FAFAFA;
font-family:Figtree,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#232323}
.card{max-width:420px;margin:24px;padding:32px 24px;background:#fff;border:1px solid #D8D8D8;border-radius:24px;text-align:center}
h1{font-size:22px;margin:16px 0 8px}p{color:#585858;line-height:1.5;margin:6px 0}.muted{font-size:14px}
.badge{width:64px;height:64px;margin:auto;border-radius:50%;display:grid;place-items:center;font-size:32px;font-weight:800}
.ok{background:#E8F5DF;color:#0E4B35}.bad{background:#FDECEA;color:#B42318}`;

/** Status page (the mobile in-app browser closes itself when it sees this URL). */
function resultPage({ title, message, success }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${PAGE_CSS}</style></head>
<body><main class="card">
<div class="badge ${success ? 'ok' : 'bad'}" aria-hidden="true">${success ? '&#10003;' : '!'}</div>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<p class="muted">You can return to the Serviqo app.</p>
</main></body></html>`;
}

module.exports = {
  HOSTS,
  PAID_STATES,
  SafepayError,
  getConfig,
  isConfigured,
  publicStatus,
  toMinor,
  createTracker,
  passportToken,
  checkoutUrl,
  fetchTracker,
  verifyWebhook,
  resultPage,
  _resetPassportCache: () => { passportCache = { token: null, expires: 0, key: '' }; },
};
