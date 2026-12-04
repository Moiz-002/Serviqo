const express = require('express');
const multer = require('multer');
const { checkAuth, checkRole } = require('../middlewares/auth');
const { rateLimit, byUser } = require('../middlewares/rateLimit');
const { MAX_AUDIO_BYTES } = require('../services/assistantVoice');
const controller = require('../controllers/assistant');

const router = express.Router();

// Audio stays in memory: it is forwarded to the AI service and never stored.
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
});

function receiveAudio(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  return audioUpload.single('audio')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Audio clip is too long; keep it under about 60 seconds' });
    return res.status(400).json({ error: 'Invalid audio upload' });
  });
}

const messageLimit = rateLimit({ keyPrefix: 'assistant-message', windowMs: 60_000, max: Number(process.env.ASSISTANT_MESSAGES_PER_MINUTE) || 20, key: byUser });
const voiceLimit = rateLimit({ keyPrefix: 'assistant-voice', windowMs: 60_000, max: Number(process.env.ASSISTANT_VOICE_PER_MINUTE) || 12, key: byUser });

router.use(checkAuth, checkRole('customer', 'worker'));
router.get('/config', controller.getAssistantConfig);
router.post('/message', messageLimit, controller.sendAssistantMessage);
router.post('/confirm', messageLimit, controller.confirmAssistantAction);
router.post('/transcribe', voiceLimit, express.json({ limit: '3mb' }), receiveAudio, controller.transcribeAudio);
router.post('/speak', voiceLimit, controller.speakText);
router.get('/conversations', controller.getConversations);
router.get('/conversations/:conversationId', controller.getConversation);
router.delete('/conversations/:conversationId', controller.removeConversation);

module.exports = router;
