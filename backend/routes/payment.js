const express = require('express');
const { checkAuth, checkRole } = require('../middlewares/auth');
const { rateLimit, byUser } = require('../middlewares/rateLimit');
const controller = require('../controllers/payment');

const router = express.Router();

// Limits how often a customer can open new Safepay checkouts.
const payLimit = rateLimit({
  keyPrefix: 'payment-attempt',
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.PAYMENT_ATTEMPTS_PER_10_MIN) || 10,
  key: byUser,
  message: 'Too many payment attempts. Please wait a few minutes and try again.',
});

// Safepay hosted checkout. These are reached by the customer's browser and by
// Safepay's servers, so they carry no Serviqo session. Nothing they say is
// trusted: results are confirmed with Safepay's API, webhooks are signed.
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.get('/safepay/return/:paymentId', asyncRoute(controller.safepayReturn));
router.post('/safepay/return/:paymentId', asyncRoute(controller.safepayReturn));
router.get('/safepay/cancel/:paymentId', asyncRoute(controller.safepayCancel));
// Query-string form, kept for checkouts started before the path form.
router.get('/safepay/return', asyncRoute(controller.safepayReturn));
router.get('/safepay/cancel', asyncRoute(controller.safepayCancel));
router.get('/safepay/done', controller.safepayDone);
router.post('/safepay/webhook', asyncRoute(controller.safepayWebhook));

router.use(checkAuth);

router.get('/rules', controller.getCommissionRules);
router.get('/mine', checkRole('customer', 'worker'), controller.getMyPayments);
router.get('/jobs/:jobId/quote', checkRole('customer'), controller.getPaymentQuote);
router.post('/jobs/:jobId', checkRole('customer'), payLimit, controller.startPayment);
router.get('/', checkRole('admin'), controller.getAllPayments);
router.get('/:paymentId/status', checkRole('customer'), controller.getPaymentStatus);
router.get('/:paymentId', controller.getPaymentById);

module.exports = router;
