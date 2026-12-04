// Shared client settings for the Python AI service (Modules 9, 10 and 11).

class AiServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
  }
}

function aiServiceUrl(pathname) {
  const baseUrl = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('AI_SERVICE_URL must be a valid URL');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  if (!localHosts.has(parsed.hostname) && !process.env.AI_SERVICE_TOKEN) {
    throw new Error('AI_SERVICE_TOKEN is required when the AI service is not local');
  }
  return `${baseUrl.replace(/\/+$/, '')}${pathname}`;
}

function aiServiceHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.AI_SERVICE_TOKEN) {
    headers.Authorization = `Bearer ${process.env.AI_SERVICE_TOKEN}`;
  }
  return headers;
}

// POSTs JSON to the AI service. Failures surface as AiServiceError: 503 for
// timeouts, network errors and upstream overload, otherwise the AI service's
// own 4xx status so callers can tell bad input from unavailability.
async function postAiService(pathname, body, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(aiServiceUrl(pathname), {
      method: 'POST',
      headers: aiServiceHeaders(),
      signal: controller.signal,
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new AiServiceError(503, error.name === 'AbortError' ? 'AI service timed out' : 'AI service is unreachable');
  } finally {
    clearTimeout(timeout);
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const status = [400, 413, 415, 422].includes(response.status) ? response.status : 503;
    const detail = typeof payload?.detail === 'string' ? payload.detail : `AI service returned ${response.status}`;
    throw new AiServiceError(status, detail);
  }
  return payload;
}

module.exports = { aiServiceUrl, aiServiceHeaders, postAiService, AiServiceError };
