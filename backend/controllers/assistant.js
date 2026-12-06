const {
  handleMessage,
  confirmAction,
  listConversations,
  getConversationMessages,
  deleteConversation,
  AssistantError,
  MAX_MESSAGE_LENGTH,
} = require('../services/assistant');
const { transcribe, synthesize, voiceEnabled, MAX_AUDIO_BYTES, MAX_SPEECH_CHARS } = require('../services/assistantVoice');
const { AiServiceError } = require('../services/aiService');
const { CATEGORIES } = require('../services/assistantCatalog');

const LANGUAGES = ['en', 'ur', 'auto'];
const INPUT_MODES = ['text', 'voice'];

function sendError(res, error) {
  if (error instanceof AssistantError || error instanceof AiServiceError) {
    return res.status(error.status).json({ error: error.message });
  }
  throw error;
}

async function sendAssistantMessage(req, res) {
  const { text, conversationId, language = 'auto', inputMode = 'text', pagePath = '', voice = 'female' } = req.body || {};
  if (!LANGUAGES.includes(language)) return res.status(400).json({ error: 'Language must be en, ur or auto' });
  if (!INPUT_MODES.includes(inputMode)) return res.status(400).json({ error: 'Input mode must be text or voice' });
  if (!['female', 'male'].includes(voice)) return res.status(400).json({ error: 'Voice must be female or male' });
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Message text is required' });
  if (text.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: `Message must be at most ${MAX_MESSAGE_LENGTH} characters` });
  if (typeof pagePath !== 'string' || pagePath.length > 200) return res.status(400).json({ error: 'Invalid page path' });
  if (conversationId !== undefined && conversationId !== null && typeof conversationId !== 'string') {
    return res.status(400).json({ error: 'Invalid conversation' });
  }
  try {
    const result = await handleMessage({
      user: req.user,
      conversationId: conversationId || undefined,
      text,
      language,
      inputMode,
      pagePath,
      persona: voice,
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error);
  }
}

async function confirmAssistantAction(req, res) {
  const { actionId, confirmed } = req.body || {};
  if (typeof actionId !== 'string') return res.status(400).json({ error: 'actionId is required' });
  if (typeof confirmed !== 'boolean') return res.status(400).json({ error: 'confirmed must be true or false' });
  try {
    const result = await confirmAction(req.user, actionId, confirmed);
    return res.json(result);
  } catch (error) {
    return sendError(res, error);
  }
}

// Accepts multipart/form-data (field "audio") from browsers and Flutter, or
// JSON { audioBase64, mimeType } for clients that cannot send multipart.
async function transcribeAudio(req, res) {
  const language = req.body?.language === 'ur' ? 'ur' : 'en';
  let buffer;
  let mimeType;
  let filename;
  if (req.file) {
    buffer = req.file.buffer;
    mimeType = req.file.mimetype;
    filename = req.file.originalname;
  } else if (typeof req.body?.audioBase64 === 'string') {
    if (req.body.audioBase64.length > Math.ceil(MAX_AUDIO_BYTES * 4 / 3) + 8) {
      return res.status(413).json({ error: 'Audio clip is too long; keep it under about 60 seconds' });
    }
    buffer = Buffer.from(req.body.audioBase64, 'base64');
    mimeType = req.body.mimeType;
    filename = req.body.filename;
  } else {
    return res.status(400).json({ error: 'Send an audio file in the "audio" field' });
  }
  try {
    return res.json(await transcribe({ buffer, mimeType, filename, language }));
  } catch (error) {
    return sendError(res, error);
  }
}

async function speakText(req, res) {
  const { text, language = 'en', voice = 'female' } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Text is required' });
  if (!['en', 'ur'].includes(language)) return res.status(400).json({ error: 'Language must be en or ur' });
  if (!['female', 'male'].includes(voice)) return res.status(400).json({ error: 'Voice must be female or male' });
  try {
    const audio = await synthesize({ text, language, voice });
    if (req.query.format === 'binary' || req.accepts(['application/json', 'audio/wav']) === 'audio/wav') {
      res.set('Content-Type', audio.mimeType);
      res.set('Cache-Control', 'private, max-age=3600');
      return res.send(Buffer.from(audio.audioBase64, 'base64'));
    }
    return res.json(audio);
  } catch (error) {
    return sendError(res, error);
  }
}

// Lets web and mobile clients adapt their UI without hard-coding limits.
function getAssistantConfig(req, res) {
  const ai = process.env.ASSISTANT_AI_ENABLED !== 'false';
  return res.json({
    role: req.user.role,
    languages: [{ code: 'en', label: 'English' }, { code: 'ur', label: 'اردو', rtl: true }],
    ai,
    voice: {
      transcription: ai && voiceEnabled(),
      speech: ai && voiceEnabled(),
      maxAudioBytes: MAX_AUDIO_BYTES,
      maxSpeechChars: MAX_SPEECH_CHARS,
      acceptedAudioTypes: ['audio/mp4', 'audio/aac', 'audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/flac'],
      // Spoken-reply personas the client can offer. The persona also sets the
      // Urdu grammar (feminine vs masculine first person), so replies match.
      personas: [
        { code: 'female', label: 'Female', urdu: 'خاتون' },
        { code: 'male', label: 'Male', urdu: 'مرد' },
      ],
      defaultPersona: 'female',
    },
    maxMessageLength: MAX_MESSAGE_LENGTH,
    categories: CATEGORIES.map(({ name, urdu, description }) => ({ name, urdu, description })),
    suggestions: req.user.role === 'customer'
      ? { en: ['I need a plumber in Lahore', 'Show my jobs', 'How do I accept a bid?'], ur: ['مجھے لاہور میں پلمبر چاہیے', 'میرے کام دکھائیں', 'بولی کیسے قبول کروں؟'] }
      : { en: ['Find open jobs in Lahore', 'Show my bids', 'How do I get verified?'], ur: ['لاہور میں کھلے کام دکھائیں', 'میری بولیاں دکھائیں', 'ویریفائیڈ کیسے بنوں؟'] },
  });
}

async function getConversations(req, res) {
  return res.json({ conversations: await listConversations(req.user, { limit: req.query.limit }) });
}

async function getConversation(req, res) {
  try {
    return res.json(await getConversationMessages(req.user, req.params.conversationId, { before: req.query.before, limit: req.query.limit }));
  } catch (error) {
    return sendError(res, error);
  }
}

async function removeConversation(req, res) {
  try {
    await deleteConversation(req.user, req.params.conversationId);
    return res.json({ message: 'Conversation deleted' });
  } catch (error) {
    return sendError(res, error);
  }
}

module.exports = {
  sendAssistantMessage,
  confirmAssistantAction,
  transcribeAudio,
  speakText,
  getAssistantConfig,
  getConversations,
  getConversation,
  removeConversation,
};
