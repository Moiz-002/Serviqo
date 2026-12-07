const test = require('node:test');
const assert = require('node:assert/strict');

const Translation = require('../models/Translation');
const aiService = require('../services/aiService');

function load(t, { rows, reply }) {
  const sent = [];
  t.mock.method(aiService, 'postAiService', async (_path, body) => {
    sent.push(body.texts);
    return { translations: body.texts.map(reply) };
  });
  t.mock.method(Translation, 'find', () => ({ select: () => ({ lean: async () => rows }) }));
  t.mock.method(Translation, 'updateMany', () => ({ catch: () => {} }));
  const writes = t.mock.method(Translation, 'bulkWrite', async () => ({}));
  delete require.cache[require.resolve('../services/translation')];
  const { translateTexts } = require('../services/translation');
  return { translateTexts, sent, writes };
}

const crypto = require('crypto');
const key = (text) => crypto.createHash('sha256').update(`ur\u0000${text}`).digest('hex');

test('an old cached result left in English (a location) is translated again', async (t) => {
  const { translateTexts, sent, writes } = load(t, {
    rows: [{ key: key('Gulberg, Lahore'), translated: 'Gulberg, Lahore' }],
    reply: () => 'گلبرگ، لاہور',
  });
  const result = await translateTexts(['Gulberg, Lahore'], 'ur');
  assert.deepEqual(result.translations, ['گلبرگ، لاہور']);
  assert.deepEqual(sent, [['Gulberg, Lahore']]);
  const update = writes.mock.calls[0].arguments[0][0].updateOne.update;
  assert.equal(update.$set.translated, 'گلبرگ، لاہور');
  assert.equal(update.$set.revision, 2);
});

test('good cached Urdu and current-revision results are reused without AI calls', async (t) => {
  const { translateTexts, sent } = load(t, {
    rows: [
      { key: key('Fix the fan'), translated: 'پنکھا ٹھیک کریں' },
      { key: key('Safepay'), translated: 'Safepay', revision: 2 },
    ],
    reply: () => 'x',
  });
  const result = await translateTexts(['Fix the fan', 'Safepay'], 'ur');
  assert.deepEqual(result.translations, ['پنکھا ٹھیک کریں', 'Safepay']);
  assert.equal(sent.length, 0);
});
