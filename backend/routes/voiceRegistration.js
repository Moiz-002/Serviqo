const express = require('express');
const multer = require('multer');
const { rateLimit } = require('../middlewares/rateLimit');
const { MAX_AUDIO_BYTES } = require('../services/assistantVoice');
const controller = require('../controllers/voiceRegistration');

const router = express.Router();
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } });
function receiveAudio(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  return audioUpload.single('audio')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Audio clip is too long; keep it under about 60 seconds' });
    return res.status(400).json({ error: 'Invalid audio upload' });
  });
}

// Generous enough for one full registration (~10 questions with retries),
// tight enough to stop abuse of the public speech endpoints.
const WINDOW = 10 * 60 * 1000;
const speakLimit = rateLimit({ keyPrefix: 'voice-reg-speak', windowMs: WINDOW, max: Number(process.env.VOICE_REG_SPEAK_PER_10_MIN) || 40 });
const listenLimit = rateLimit({ keyPrefix: 'voice-reg-listen', windowMs: WINDOW, max: Number(process.env.VOICE_REG_LISTEN_PER_10_MIN) || 40 });
const extractLimit = rateLimit({ keyPrefix: 'voice-reg-extract', windowMs: WINDOW, max: Number(process.env.VOICE_REG_EXTRACT_PER_10_MIN) || 60 });

router.get('/config', controller.getConfig);
router.post('/speak', speakLimit, express.json({ limit: '8kb' }), asyncRoute(controller.speakPrompt));
router.post('/transcribe', listenLimit, express.json({ limit: '3mb' }), receiveAudio, asyncRoute(controller.transcribeAudio));
router.post('/extract', extractLimit, express.json({ limit: '8kb' }), asyncRoute(controller.extract));

module.exports = router;
