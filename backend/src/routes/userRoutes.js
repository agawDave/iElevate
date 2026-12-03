const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { requireAuth } = require('../middleware/authMiddleware');
const { storageDirectory } = require('../config/storage');
const {
	getMyProfile,
	updateMyProfile,
	getPublicProfile,
	getMyPreferredSetup,
	updateMyPreferredSetup,
	changeMyPassword,
} = require('../controllers/userController');
const { listMyOwnSkills, addOwnSkill, updateOwnSkill, removeOwnSkill } = require('../controllers/ownSkillController');

const router = express.Router();
const uploadDirectory = storageDirectory('uploads');
const upload = multer({
	storage: multer.diskStorage({
		destination: uploadDirectory,
		filename: (req, file, callback) => {
			callback(null, `${req.user.id}-${Date.now()}${path.extname(file.originalname).toLowerCase()}`);
		},
	}),
	fileFilter: (req, file, callback) => callback(null, file.mimetype.startsWith('image/')),
	limits: { fileSize: 5 * 1024 * 1024 },
});

router.get('/me', requireAuth, getMyProfile);
router.patch('/me', requireAuth, upload.single('avatar'), updateMyProfile);
// Wrong current passwords count, so a signed-in session can't be used to guess it.
// Counted per account, so people sharing one internet address (a training room) don't block each other.
const passwordLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, skipSuccessfulRequests: true, keyGenerator: (req) => String(req.user.id), message: { success: false, message: 'Too many tries. Please wait 15 minutes and try again.' } });
router.put('/me/password', requireAuth, passwordLimiter, changeMyPassword);
router.get('/me/preferred-setup', requireAuth, getMyPreferredSetup);
router.put('/me/preferred-setup', requireAuth, updateMyPreferredSetup);
// A beneficiary's own skills (their skill profile on My Learning Plan).
router.get('/me/own-skills', requireAuth, listMyOwnSkills);
router.post('/me/own-skills', requireAuth, addOwnSkill);
router.put('/me/own-skills/:skillId', requireAuth, updateOwnSkill);
router.delete('/me/own-skills/:skillId', requireAuth, removeOwnSkill);
router.get('/:id', getPublicProfile);

module.exports = router;
