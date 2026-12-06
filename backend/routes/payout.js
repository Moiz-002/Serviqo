const express = require('express');
const { checkAuth, checkRole } = require('../middlewares/auth');
const { rateLimit, byUser } = require('../middlewares/rateLimit');
const controller = require('../controllers/payout');

const router = express.Router();

const withdrawLimit = rateLimit({
  keyPrefix: 'payout-request',
  windowMs: 10 * 60 * 1000,
  max: 10,
  key: byUser,
  message: 'Too many withdrawal requests. Please wait a few minutes and try again.',
});

router.use(checkAuth);
router.get('/mine', checkRole('worker'), controller.getMyPayouts);
router.post('/', checkRole('worker'), withdrawLimit, controller.requestPayout);
router.get('/', checkRole('admin'), controller.getAllPayouts);
router.patch('/:payoutId', checkRole('admin'), controller.processPayout);

module.exports = router;
