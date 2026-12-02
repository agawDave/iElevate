const express = require('express');
const multer = require('multer');
const path = require('path');
const { requireAuth } = require('../middleware/authMiddleware');
const { storageDirectory } = require('../config/storage');
const {
	getMyProfile,
	updateMyProfile,
	getPublicProfile,
	getMyPreferredSetup,
	updateMyPreferredSetup,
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
router.get('/me/preferred-setup', requireAuth, getMyPreferredSetup);
router.put('/me/preferred-setup', requireAuth, updateMyPreferredSetup);
// A beneficiary's own skills (their skill profile on My Learning Plan).
router.get('/me/own-skills', requireAuth, listMyOwnSkills);
router.post('/me/own-skills', requireAuth, addOwnSkill);
router.put('/me/own-skills/:skillId', requireAuth, updateOwnSkill);
router.delete('/me/own-skills/:skillId', requireAuth, removeOwnSkill);
router.get('/:id', getPublicProfile);

module.exports = router;
