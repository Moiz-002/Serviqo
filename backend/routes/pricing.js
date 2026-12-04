const express = require('express');
const { checkAuth, checkRole } = require('../middlewares/auth');
const {
  getEstimate,
  submitFeedback,
  getFeedback,
  getPricingPerformance,
} = require('../controllers/pricing');

const router = express.Router();
router.use(checkAuth);
router.post('/estimate', checkRole('customer'), getEstimate);
router.get('/jobs/:jobId/feedback', checkRole('customer'), getFeedback);
router.put('/jobs/:jobId/feedback', checkRole('customer'), submitFeedback);
router.get('/performance', checkRole('admin'), getPricingPerformance);

module.exports = router;
