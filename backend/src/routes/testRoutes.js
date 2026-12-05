const express = require('express');
const { requireAuth, actAsSpecialist } = require('../middleware/authMiddleware');
const { listQuestions, createQuestion, createQuestions, updateQuestion, deleteQuestion, takeTest, openPostTest, finishStudying } = require('../controllers/testController');

const router = express.Router();

// Specialists: the pre-test and post-test questions for a topic they teach
// (each question belongs to one: body.kind = pre | post). /bulk adds many at
// once (a pasted quiz or a Word file). The admin can write them for a
// specialist (X-Act-As-Specialist).
router.get('/', requireAuth, actAsSpecialist, listQuestions);
router.post('/', requireAuth, actAsSpecialist, createQuestion);
router.post('/bulk', requireAuth, actAsSpecialist, createQuestions);
router.put('/:questionId', requireAuth, actAsSpecialist, updateQuestion);
router.delete('/:questionId', requireAuth, actAsSpecialist, deleteQuestion);
// Legacy learner endpoint; it no longer opens the post-test. Before /:kind,
// which would catch it.
router.post('/module/:moduleId/finish', requireAuth, finishStudying);
// Learners: take the pre-test or the post-test (kind = pre | post).
router.post('/module/:moduleId/:kind', requireAuth, takeTest);
// Specialists: open a learner's post-test after all activity outputs are reviewed.
router.post('/module/:moduleId/learners/:beneficiaryId/open-post', requireAuth, openPostTest);

module.exports = router;
