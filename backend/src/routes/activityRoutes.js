const express = require('express');
const { requireAuth, actAsSpecialist } = require('../middleware/authMiddleware');
const { uploadActivityFile } = require('../middleware/activityFileUpload');
const {
  listActivities,
  createActivity,
  updateActivity,
  deleteActivity,
  learnerOutputs,
  rateOutput,
  submitOutput,
  specialistSummary,
  learnerModule,
  learnerOpenedModule,
  learnerProgress,
} = require('../controllers/activityController');
const { taskFileLink, answerFileLink, streamActivityFile } = require('../controllers/activityFileController');

const router = express.Router();

// Files (an activity's file, learners' outputs, portfolio items, résumés),
// opened through a short-lived link (the token is the auth).
router.get('/files/:kind(task|answer|portfolio|resume)/:id', streamActivityFile);
router.get('/answers/:answerId/file/link', requireAuth, answerFileLink);
router.get('/:activityId/file/link', requireAuth, actAsSpecialist, taskFileLink);
// Specialists: their activities for a topic (the admin building a module acts
// as the specialist), a learner's outputs, and rating one.
// Creating and editing take a form, with an optional file to download first.
router.get('/', requireAuth, actAsSpecialist, listActivities);
router.post('/', requireAuth, actAsSpecialist, uploadActivityFile, createActivity);
router.put('/:activityId', requireAuth, actAsSpecialist, uploadActivityFile, updateActivity);
router.delete('/:activityId', requireAuth, actAsSpecialist, deleteActivity);
router.get('/outputs', requireAuth, learnerOutputs);
router.post('/outputs/:answerId/rate', requireAuth, rateOutput);
// Specialists: their learners' test scores, face-to-face hours and outputs to rate.
router.get('/summary', requireAuth, specialistSummary);
// Learners: progress on their topics, the module page, sending an output.
router.get('/progress', requireAuth, learnerProgress);
router.get('/module/:moduleId', requireAuth, learnerModule);
router.post('/:activityId/output', requireAuth, uploadActivityFile, submitOutput);
// Each time the learner opens the module page (an online session).
router.post('/module/:moduleId/opened', requireAuth, learnerOpenedModule);

module.exports = router;
