const express = require('express');
const { requireAuth, actAsSpecialist } = require('../middleware/authMiddleware');
const { getMyModule, saveMyModule, submitMyModule, publishModule } = require('../controllers/specialistModuleController');

// A specialist's own module for one ELEVATE topic (topicId = the topic's id).
// The admin can build it for a specialist (X-Act-As-Specialist) and publish it.
const router = express.Router();

router.use(requireAuth, actAsSpecialist);
router.get('/:topicId', getMyModule);
router.put('/:topicId', saveMyModule);
router.post('/:topicId/submit', submitMyModule);
router.post('/:topicId/publish', publishModule);

module.exports = router;
