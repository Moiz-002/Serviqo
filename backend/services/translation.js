// Translates content text for the Urdu (or English) interface, with a
// database cache in front of the AI service so each distinct text costs one
// Gemini call in total. If the AI service is down the original text is
// returned unchanged: translation must never break a page.

const crypto = require('crypto');
const Translation = require('../models/Translation');
const { postAiService } = require('./aiService');

const TARGETS = ['ur', 'en'];
const MAX_TEXTS = 40;
const MAX_TEXT_CHARS = 2000;
const BATCH_SIZE = 20;
const BATCH_CHAR_BUDGET = 12000;
const TIMEOUT_MS = 28000;
// Bump when the translation prompt changes in a way that should redo cached
// results that came back untranslated (e.g. revision 2 writes place names
// such as "Gulberg, Lahore" in Urdu script instead of leaving them in English).
const REVISION = 2;

const cacheKey = (target, text) => crypto.createHash('sha256').update(`${target}\u0000${text}`).digest('hex');

// Text that needs no translation: empty, digits/symbols only, or already
// written mostly in the target script.
function needsTranslation(text, target) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const arabicScript = (text.match(/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g) || []).length;
  if (target === 'ur') return latin >= 2 && latin > arabicScript;
  return arabicScript >= 2 && arabicScript > latin;
}

function chunk(texts) {
  const batches = [];
  let current = [];
  let size = 0;
  for (const text of texts) {
    if (current.length && (current.length >= BATCH_SIZE || size + text.length > BATCH_CHAR_BUDGET)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function translateTexts(texts, target = 'ur') {
  if (!TARGETS.includes(target)) throw Object.assign(new Error('target must be ur or en'), { status: 400 });
  const input = texts.map((text) => (typeof text === 'string' ? text.slice(0, MAX_TEXT_CHARS) : ''));
  const result = [...input];

  const pending = [...new Set(input.filter((text) => needsTranslation(text, target)))];
  if (!pending.length) return { translations: result, translatedCount: 0, failed: 0 };

  const keys = new Map(pending.map((text) => [text, cacheKey(target, text)]));
  const rows = await Translation.find({ key: { $in: [...keys.values()] } }).select('key translated revision').lean();
  // An older-revision result that is still untranslated (e.g. a location
  // left in English) is redone once with the current prompt.
  const stale = (row) => (row.revision || 1) < REVISION && needsTranslation(row.translated, target);
  const cached = rows.filter((row) => !stale(row));
  const byKey = new Map(cached.map((row) => [row.key, row.translated]));
  if (cached.length) {
    Translation.updateMany({ key: { $in: cached.map((row) => row.key) } }, { $inc: { hits: 1 } }).catch(() => {});
  }

  const found = new Map();
  const missing = [];
  pending.forEach((text) => {
    const hit = byKey.get(keys.get(text));
    if (hit !== undefined) found.set(text, hit);
    else missing.push(text);
  });

  let failed = 0;
  if (missing.length && process.env.TRANSLATION_AI_ENABLED !== 'false') {
    const batches = chunk(missing);
    const outcomes = await Promise.allSettled(batches.map(async (batch) => {
      const payload = await postAiService('/v1/translate', { texts: batch, target }, TIMEOUT_MS);
      const translations = Array.isArray(payload?.translations) ? payload.translations : [];
      if (translations.length !== batch.length) throw new Error('translation count mismatch');
      const docs = batch.map((text, index) => ({ text, translated: String(translations[index] || '').trim() }))
        .filter((row) => row.translated);
      docs.forEach((row) => found.set(row.text, row.translated));
      if (docs.length) {
        await Translation.bulkWrite(docs.map((row) => ({
          updateOne: {
            filter: { key: keys.get(row.text) },
            update: {
              $setOnInsert: { key: keys.get(row.text), target },
              $set: { translated: row.translated, revision: REVISION },
            },
            upsert: true,
          },
        })), { ordered: false }).catch(() => {});
      }
    }));
    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'rejected') {
        failed += batches[index].length;
        console.warn('Translation batch failed:', outcome.reason?.message || outcome.reason);
      }
    });
  } else {
    failed = missing.length;
  }

  for (let i = 0; i < result.length; i += 1) {
    if (found.has(result[i])) result[i] = found.get(result[i]);
  }
  return { translations: result, translatedCount: found.size, failed };
}

module.exports = { translateTexts, needsTranslation, MAX_TEXTS, MAX_TEXT_CHARS };
