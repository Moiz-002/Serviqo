const test = require('node:test');
const assert = require('node:assert/strict');
const aiService = require('../services/aiService');

test('identical speech requests in flight share one AI call, then come from cache', async () => {
  let calls = 0;
  const original = aiService.postAiService;
  aiService.postAiService = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { audioBase64: 'UklGRg==', mimeType: 'audio/wav' };
  };
  delete require.cache[require.resolve('../services/assistantVoice')];
  const voice = require('../services/assistantVoice');
  try {
    const text = `dedupe-${Date.now()}`;
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => voice.synthesize({ text, language: 'ur' })));
    assert.equal(calls, 1);
    assert.deepEqual(a, b);
    assert.deepEqual(b, c);
    await voice.synthesize({ text, language: 'ur' });
    assert.equal(calls, 1);
    assert.equal(voice.speechInFlight.size, 0);
  } finally {
    aiService.postAiService = original;
    delete require.cache[require.resolve('../services/assistantVoice')];
  }
});
