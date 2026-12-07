// Module 11 voice (FE-3): speech-to-text and text-to-speech through the AI
// service's Gemini endpoints. Clients send short recorded clips (web
// MediaRecorder, Flutter `record`) and play back WAV audio, so voice works the
// same in every browser and on Android/iOS, including Urdu.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { postAiService, AiServiceError } = require('./aiService');

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_SPEECH_CHARS = 1500;
// Gemini's free tier allows only ~10 speech requests per model per day, so
// every clip is kept: in memory (recent) and on disk (survives restarts).
const SPEECH_CACHE_MAX_ITEMS = 60;
const SPEECH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SPEECH_DISK_DIR = process.env.SPEECH_CACHE_DIR || path.join(os.tmpdir(), 'serviqo-speech-cache');
// Identical requests already being generated share one call.
const speechInFlight = new Map();
const AUDIO_TYPES = new Set([
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp3', 'audio/aac',
  'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/flac',
  'audio/aiff', 'audio/x-aiff', 'audio/3gpp', 'audio/amr',
]);
// Some Android/iOS HTTP clients label recordings by extension only.
const EXTENSION_TYPES = {
  wav: 'audio/wav', mp3: 'audio/mpeg', aac: 'audio/aac', m4a: 'audio/mp4', mp4: 'audio/mp4',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac',
  aiff: 'audio/aiff', '3gp': 'audio/3gpp', amr: 'audio/amr',
};
const speechCache = new Map();

function voiceEnabled() {
  return process.env.ASSISTANT_VOICE_ENABLED !== 'false';
}

function resolveAudioType(mimeType, filename = '') {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (AUDIO_TYPES.has(base)) return base;
  // Recorded clips are often sent as video/mp4, video/webm or a generic octet stream.
  const extension = String(filename).toLowerCase().split('.').pop();
  if (EXTENSION_TYPES[extension]) return EXTENSION_TYPES[extension];
  if (base === 'video/mp4') return 'audio/mp4';
  if (base === 'video/webm') return 'audio/webm';
  return '';
}

async function transcribe({ buffer, mimeType, filename, language = 'en' }) {
  if (!voiceEnabled()) throw new AiServiceError(503, 'Voice input is disabled');
  if (!buffer?.length) throw new AiServiceError(400, 'Audio is required');
  if (buffer.length > MAX_AUDIO_BYTES) throw new AiServiceError(413, 'Audio clip is too long; keep it under about 60 seconds');
  const type = resolveAudioType(mimeType, filename);
  if (!type) throw new AiServiceError(415, 'Unsupported audio format');
  const result = await postAiService('/v1/assistant/transcribe', {
    audioBase64: buffer.toString('base64'),
    mimeType: type,
    language: language === 'ur' ? 'ur' : 'en',
  }, Number(process.env.ASSISTANT_VOICE_TIMEOUT_MS) || 30_000);
  return { text: String(result?.text || '').trim().slice(0, 2000), language: result?.language || language };
}

async function synthesize({ text, language = 'en', voice = 'female' }) {
  if (!voiceEnabled()) throw new AiServiceError(503, 'Spoken replies are disabled');
  const clean = String(text || '').trim().slice(0, MAX_SPEECH_CHARS);
  if (!clean) throw new AiServiceError(400, 'Text is required');
  const lang = language === 'ur' ? 'ur' : 'en';
  const persona = voice === 'male' ? 'male' : 'female';
  // The voice is part of the cache key: the same text in a different voice is a
  // different clip.
  const key = crypto.createHash('sha256').update(`${persona}:`).update(`${lang}\u0000${clean}`).digest('hex');
  const cached = speechCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    speechCache.delete(key);
    speechCache.set(key, cached);
    return cached.value;
  }
  if (speechInFlight.has(key)) return speechInFlight.get(key);

  const work = (async () => {
    const fromDisk = readDiskClip(key);
    if (fromDisk) {
      remember(key, fromDisk);
      return fromDisk;
    }
    const result = await postAiService('/v1/assistant/speak', { text: clean, language: lang, voice: persona }, Number(process.env.ASSISTANT_SPEAK_TIMEOUT_MS) || 45_000);
    if (!result?.audioBase64) throw new AiServiceError(503, 'Speech synthesis returned no audio');
    const value = { audioBase64: result.audioBase64, mimeType: result.mimeType || 'audio/wav' };
    remember(key, value);
    writeDiskClip(key, value);
    return value;
  })();
  speechInFlight.set(key, work);
  try {
    return await work;
  } finally {
    speechInFlight.delete(key);
  }
}

// Off under the test runner so tests never read clips from earlier runs.
function diskCacheEnabled() {
  return process.env.SPEECH_DISK_CACHE !== 'false' && !process.env.NODE_TEST_CONTEXT;
}

function remember(key, value) {
  speechCache.set(key, { value, expiresAt: Date.now() + SPEECH_CACHE_TTL_MS });
  if (speechCache.size > SPEECH_CACHE_MAX_ITEMS) speechCache.delete(speechCache.keys().next().value);
}

function readDiskClip(key) {
  if (!diskCacheEnabled()) return null;
  try {
    const file = path.join(SPEECH_DISK_DIR, `${key}.json`);
    const stat = fs.statSync(file);
    if (Date.now() - stat.mtimeMs > SPEECH_CACHE_TTL_MS) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value?.audioBase64 ? value : null;
  } catch {
    return null;
  }
}

function writeDiskClip(key, value) {
  if (!diskCacheEnabled()) return;
  try {
    fs.mkdirSync(SPEECH_DISK_DIR, { recursive: true });
    fs.writeFileSync(path.join(SPEECH_DISK_DIR, `${key}.json`), JSON.stringify(value));
  } catch (error) {
    console.warn('[voice] could not store speech clip:', error.message);
  }
}

module.exports = { transcribe, synthesize, resolveAudioType, voiceEnabled, MAX_AUDIO_BYTES, MAX_SPEECH_CHARS, speechCache, speechInFlight };
