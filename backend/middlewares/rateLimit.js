// Fixed-window rate limiter kept in process memory. It protects paid AI calls
// and login/OTP endpoints from abuse on a single instance; deployments that run
// several backend instances should front them with a shared limiter (e.g. at
// the load balancer or with a Redis-backed store).

function rateLimit({ windowMs, max, keyPrefix, key = (req) => req.ip, message = 'Too many requests. Please try again shortly.' }) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    hits.forEach((entry, id) => { if (entry.resetAt <= now) hits.delete(id); });
  }, windowMs);
  sweep.unref?.();

  return function rateLimitMiddleware(req, res, next) {
    if (process.env.RATE_LIMIT_DISABLED === 'true') return next();
    const id = `${keyPrefix}:${key(req)}`;
    const now = Date.now();
    let entry = hits.get(id);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(id, entry);
    }
    entry.count += 1;
    const remaining = Math.max(max - entry.count, 0);
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(Math.ceil((entry.resetAt - now) / 1000)));
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message, code: 'RATE_LIMITED' });
    }
    return next();
  };
}

const byUser = (req) => String(req.user?._id || req.ip);

module.exports = { rateLimit, byUser };
