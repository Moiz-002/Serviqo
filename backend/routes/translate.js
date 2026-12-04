const express = require('express');
const { rateLimit } = require('../middlewares/rateLimit');
const { translateTexts, MAX_TEXTS, MAX_TEXT_CHARS } = require('../services/translation');

const router = express.Router();

// Public, because job listings and worker profiles are read while signed
// out. Cached texts are cheap; the per-IP cap stops use as a free translator.
const translateLimit = rateLimit({
  keyPrefix: 'translate',
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.TRANSLATE_REQUESTS_PER_10_MIN) || 300,
  message: 'Too many translation requests. Please try again shortly.',
});

router.post('/', translateLimit, async (req, res) => {
  const { texts, target = 'ur' } = req.body || {};
  if (!Array.isArray(texts) || texts.length === 0 || texts.length > MAX_TEXTS) {
    return res.status(400).json({ error: `Send between 1 and ${MAX_TEXTS} texts` });
  }
  if (!texts.every((text) => typeof text === 'string')) {
    return res.status(400).json({ error: 'Every text must be a string' });
  }
  if (texts.some((text) => text.length > MAX_TEXT_CHARS)) {
    return res.status(400).json({ error: `Each text must be at most ${MAX_TEXT_CHARS} characters` });
  }
  if (!['ur', 'en'].includes(target)) return res.status(400).json({ error: 'target must be ur or en' });

  const result = await translateTexts(texts, target);
  // Cached for a day in the browser: a text's translation does not change.
  res.set('Cache-Control', 'private, max-age=86400');
  return res.json({ target, translations: result.translations, partial: result.failed > 0 });
});

module.exports = router;
