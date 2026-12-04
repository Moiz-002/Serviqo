// Content translation for the Urdu interface: caching, script detection,
// limits, and the fallback to original text when the AI service is down.
//
// Run with: npm run test:e2e

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.PRICING_AI_ENABLED = 'false';
process.env.ASSISTANT_AI_ENABLED = 'false';
process.env.RATE_LIMIT_DISABLED = 'true';

const { createHarness, startStubAiService } = require('./helpers');
const Translation = require('../models/Translation');

const h = createHarness('serviqo_translate_e2e');
let ai;
let mode = 'ok';

test.before(async () => {
  ai = await startStubAiService(async (url, body) => {
    if (url !== '/v1/translate') return { status: 404, json: { detail: 'unknown' } };
    if (mode === 'down') return { status: 503, json: { detail: 'Gemini busy' } };
    return { json: { target: body.target, model: 'stub', translations: body.texts.map((text) => `اردو:${text}`) } };
  });
  process.env.AI_SERVICE_URL = ai.url;
  await h.start();
});
test.after(async () => {
  await h.stop();
  await ai?.close();
});

test('content translation API', async (t) => {
  if (h.skipReason) {
    t.skip(h.skipReason);
    return;
  }

  await t.test('translates English, leaves Urdu, numbers and blanks alone, keeps order', async () => {
    const texts = ['Fix leaking kitchen tap', 'نل ٹھیک کریں', '4,500', '', 'Fix leaking kitchen tap'];
    const res = await h.api('/translate', { method: 'POST', body: { texts, target: 'ur' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.translations, ['اردو:Fix leaking kitchen tap', 'نل ٹھیک کریں', '4,500', '', 'اردو:Fix leaking kitchen tap']);
    assert.equal(res.body.partial, false);
    const calls = ai.requests.filter((r) => r.url === '/v1/translate');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.texts, ['Fix leaking kitchen tap'], 'duplicates and non-English text are not sent');
  });

  await t.test('second request is served from the cache without calling the AI', async () => {
    const before = ai.requests.length;
    const res = await h.api('/translate', { method: 'POST', body: { texts: ['Fix leaking kitchen tap'] } });
    assert.equal(res.body.translations[0], 'اردو:Fix leaking kitchen tap');
    assert.equal(ai.requests.length, before);
    assert.equal(await Translation.countDocuments(), 1);
  });

  await t.test('when the AI is down the original text comes back, marked partial, and nothing is cached', async () => {
    mode = 'down';
    const res = await h.api('/translate', { method: 'POST', body: { texts: ['Paint two rooms'] } });
    mode = 'ok';
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.translations, ['Paint two rooms']);
    assert.equal(res.body.partial, true);
    assert.equal(await Translation.countDocuments({}), 1);
  });

  await t.test('large batches are split across several AI calls', async () => {
    const before = ai.requests.length;
    const texts = Array.from({ length: 40 }, (_, i) => `Install ceiling fan number ${i}`);
    const res = await h.api('/translate', { method: 'POST', body: { texts } });
    assert.equal(res.body.translations.length, 40);
    assert.ok(res.body.translations.every((text, i) => text === `اردو:${texts[i]}`));
    assert.equal(ai.requests.length - before, 2);
  });

  await t.test('rejects invalid input', async () => {
    assert.equal((await h.api('/translate', { method: 'POST', body: { texts: [] } })).status, 400);
    assert.equal((await h.api('/translate', { method: 'POST', body: { texts: Array(41).fill('a') } })).status, 400);
    assert.equal((await h.api('/translate', { method: 'POST', body: { texts: ['x'.repeat(2001)] } })).status, 400);
    assert.equal((await h.api('/translate', { method: 'POST', body: { texts: [42] } })).status, 400);
    assert.equal((await h.api('/translate', { method: 'POST', body: { texts: ['hi'], target: 'fr' } })).status, 400);
  });
});
