const express = require('express');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');
const {
  updateUserStatus,
  deleteUser,
  restoreUser,
  analytics,
} = require('../controllers/adminController');
const { listActivity, getReport } = require('../controllers/reportController');
const {
  listBeneficiaries,
  getBeneficiary,
  listSpecialists,
  getSpecialist,
  listUsers,
  navCounts,
} = require('../controllers/adminDirectoryController');
const { listModulesForReview, getModuleForReview, reviewSpecialistModule, listTopicSpecialists } = require('../controllers/specialistModuleController');
const { createAnnouncement, updateAnnouncement, deleteAnnouncement } = require('../controllers/announcementController');
const { beneficiaryPortfolio } = require('../controllers/portfolioController');
const { adminOverview } = require('../controllers/adminOverviewController');
const { openAdminChat } = require('../controllers/messageController');
const {
  createSpecialist, updateSpecialist, listInvites, createInvite, revokeInvite, setUserType,
} = require('../controllers/specialistAccountController');
const {
  getTrainingDesign,
  addPhase,
  updatePhase,
  deletePhase,
  saveGoals,
  saveObjectiveQuestions,
  addModule,
  updateModule,
  moveModule,
  setModuleHidden,
  removeModule,
} = require('../controllers/trainingDesignController');

const router = express.Router();

router.use(requireAuth, requireRole('admin', 'moderator'));

router.get('/overview', adminOverview);
router.get('/nav-counts', navCounts);
router.get('/analytics', analytics);
// Tracking and reporting: activity log, and participation / progress / completed reports.
router.get('/activity', listActivity);
router.get('/reports', getReport);

// Directories (search, filter, server-side pagination).
router.get('/beneficiaries', listBeneficiaries);
router.get('/beneficiaries/:id', getBeneficiary);
router.get('/beneficiaries/:id/portfolio', beneficiaryPortfolio);
router.get('/specialists', listSpecialists);
// Specialists join by the admin's invite link, or the admin creates their account.
router.post('/specialists', createSpecialist);
router.get('/specialist-invites', listInvites);
router.post('/specialist-invites', createInvite);
router.delete('/specialist-invites/:id', revokeInvite);
router.get('/specialists/:id', getSpecialist);
router.patch('/specialists/:id', updateSpecialist);
router.get('/users', listUsers);
router.patch('/users/:userId/status', updateUserStatus);
// Switch someone between beneficiary and specialist.
router.patch('/users/:id/user-type', setUserType);
router.delete('/users/:userId', deleteUser);
router.post('/users/:userId/restore', restoreUser);
router.post('/users/:userId/chat', openAdminChat);

// Training design: the ELEVATE phases (each with its year) and their modules, managed by the project leader.
router.get('/training-design', getTrainingDesign);
router.post('/training-design/phases', addPhase);
router.patch('/training-design/phases/:number', updatePhase);
router.delete('/training-design/phases/:number', deletePhase);
// The answers to the pre-assessment's "main goal" question.
router.put('/training-design/goals', saveGoals);
// One main objective's pre-assessment questions (each checks a module).
router.put('/training-design/goals/:value/questions', saveObjectiveQuestions);
router.post('/training-design/modules', addModule);
router.put('/training-design/modules/:moduleId', updateModule);
router.post('/training-design/modules/:moduleId/move', moveModule);
router.patch('/training-design/modules/:moduleId', setModuleHidden);
router.delete('/training-design/modules/:moduleId', removeModule);
// Who teaches a module, so the admin can build its content for one of them.
router.get('/training-design/modules/:topicId/specialists', listTopicSpecialists);

// Module approval: the modules specialists create for ELEVATE topics.
router.get('/modules', listModulesForReview);
router.get('/modules/:moduleId', getModuleForReview);
router.patch('/modules/:moduleId', reviewSpecialistModule);

// Announcements to everyone in iELEVATE (everyone reads them at /api/announcements).
router.post('/announcements', createAnnouncement);
router.put('/announcements/:announcementId', updateAnnouncement);
router.delete('/announcements/:announcementId', deleteAnnouncement);

module.exports = router;
