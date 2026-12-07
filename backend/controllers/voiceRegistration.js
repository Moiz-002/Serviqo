// Voice-assisted worker registration (public: workers are not signed in
// yet while they create their account). Every route is IP rate-limited, and
// speech is limited to short prompts so it cannot be used as a free TTS API.

const { synthesize, voiceEnabled } = require('../services/assistantVoice');
const { AiServiceError } = require('../services/aiService');
const { extractField, FIELDS, CATEGORIES, CITIES } = require('../services/voiceRegistration');
const { transcribeAudio } = require('./assistant');

const MAX_PROMPT_CHARS = 300;

function getConfig(req, res) {
  return res.json({
    enabled: voiceEnabled(),
    fields: FIELDS,
    categories: Object.keys(CATEGORIES),
    cities: CITIES,
  });
}

async function speakPrompt(req, res) {
  const { text, language = 'ur', voice = 'female' } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Text is required' });
  if (text.length > MAX_PROMPT_CHARS) return res.status(400).json({ error: 'Prompt is too long' });
  if (!['en', 'ur'].includes(language)) return res.status(400).json({ error: 'Language must be en or ur' });
  try {
    const audio = await synthesize({ text, language, voice: voice === 'male' ? 'male' : 'female' });
    return res.json(audio);
  } catch (error) {
    if (error instanceof AiServiceError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
}

async function extract(req, res) {
  const { field, transcript, language = 'ur', category } = req.body || {};
  if (!FIELDS.includes(field)) return res.status(400).json({ error: `field must be one of: ${FIELDS.join(', ')}` });
  if (typeof transcript !== 'string' || !transcript.trim()) return res.status(400).json({ error: 'transcript is required' });
  if (transcript.length > 600) return res.status(400).json({ error: 'transcript is too long' });
  const result = await extractField({
    field,
    transcript,
    language: language === 'en' ? 'en' : 'ur',
    category: typeof category === 'string' && CATEGORIES[category] ? category : undefined,
  });
  return res.json({ field, understood: result.value !== null || Boolean(result.values?.length), ...result });
}

module.exports = { getConfig, speakPrompt, extract, transcribeAudio };
