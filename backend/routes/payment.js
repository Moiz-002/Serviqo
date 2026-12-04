const express = require('express');
const { checkAuth, checkRole } = require('../middlewares/auth');
const { rateLimit, byUser } = require('../middlewares/rateLimit');
const controller = require('../controllers/payment');

const router = express.Router();

// Stops scripted guessing of card numbers against the simulated gateway.
const payLimit = rateLimit({
  keyPrefix: 'payment-attempt',
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.PAYMENT_ATTEMPTS_PER_10_MIN) || 10,
  key: byUser,
  message: 'Too many payment attempts. Please wait a few minutes and try again.',
});

router.use(checkAuth);

router.get('/rules', controller.getCommissionRules);
router.get('/mine', checkRole('customer', 'worker'), controller.getMyPayments);
router.get('/jobs/:jobId/quote', checkRole('customer'), controller.getPaymentQuote);
router.post('/jobs/:jobId', checkRole('customer'), payLimit, controller.payForJob);
router.get('/', checkRole('admin'), controller.getAllPayments);
router.get('/:paymentId', controller.getPaymentById);

module.exports = router;
