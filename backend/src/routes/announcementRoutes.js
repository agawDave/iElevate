const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { listAnnouncements } = require('../controllers/announcementController');

// Everyone signed in reads the admin's announcements (posting is under /api/admin).
const router = express.Router();

router.get('/', requireAuth, listAnnouncements);

module.exports = router;
