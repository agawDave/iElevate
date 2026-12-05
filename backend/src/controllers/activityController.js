const { pool } = require('../config/db');
const { logActivity } = require('../lib/activityLog');
const { parseGoals } = require('../lib/programPhases');
const { checkActivityFile, removeActivityFile, TYPE_MESSAGE } = require('../middleware/activityFileUpload');
const { recordLearningSession, recordModuleOpened } = require('../lib/learningSessions');
const { loadTestState, loadFaceToFace, attemptDto, attemptReview, testedOut, KIND_COUNTS_SQL, kindCounts } = require('../lib/moduleTests');

// A learner's module page and progress on their topics, and the specialist's
// view of their learners: pre-test and post-test scores and face-to-face hours.
// A module is the materials (with activities), the pre-test, face-to-face
// sessions and the post-test, which the specialist opens after reviewing every
// activity output the learner submitted.
//
// Activities (module_activities, activity_type 'file'): with the materials, a
// specialist asks for an output (a budget sheet, a letter, a photo of their
// work…), optionally with a file to download first. The learner uploads their
// output; the specialist rates it with the rubric (content, completeness,
// effort, 1 to 4 each) and a comment; the rated output goes into the learner's
// portfolio. Older written and multiple-choice activities (from before) are
// left out here.
const MAX_ACTIVITIES = 30;
const MAX_PROMPT = 1000;
const MAX_FEEDBACK = 2000;
const BAD_FILE = `That file couldn't be read as what its name says. ${TYPE_MESSAGE}`;

async function resetPostTestOpening(moduleId, beneficiaryId) {
  if (beneficiaryId) {
    await pool.query(
      'UPDATE module_connections SET post_test_opened_at = NULL WHERE module_id = ? AND beneficiary_id = ?',
      [moduleId, beneficiaryId]
    );
    return;
  }
  await pool.query('UPDATE module_connections SET post_test_opened_at = NULL WHERE module_id = ?', [moduleId]);
}

function fileMeta(name, size, mimeType) {
  return name ? { name, size: Number(size) || 0, mimeType } : null;
}

function rubricOf(row) {
  return row.rubric_content === null || row.rubric_content === undefined ? null : {
    content: Number(row.rubric_content), completeness: Number(row.rubric_completeness), effort: Number(row.rubric_effort),
  };
}

// The rating needs all three scores, each 1 to 4.
function readRubric(value) {
  const scores = value && typeof value === 'object' ? [value.content, value.completeness, value.effort].map(Number) : [];
  if (scores.length !== 3 || scores.some((score) => !Number.isInteger(score) || score < 1 || score > 4)) {
    return { error: 'Score content, completeness and effort, each from 1 to 4.' };
  }
  return { value: scores };
}

async function notify(app, userId, payload) {
  const io = app.get('io');
  if (io && userId) io.to(`user:${userId}`).emit('notification:new', { type: 'module_activity', ...payload });
}

// Runs a handler that may receive an uploaded file. The file is deleted
// afterwards unless the handler saved it (req.keepUpload = true).
function withUpload(handler) {
  return async (req, res) => {
    req.keepUpload = false;
    try {
      await handler(req, res);
    } finally {
      if (req.file && !req.keepUpload) await removeActivityFile(req.file.filename);
    }
  };
}

// The specialist teaches the topic, or still has accepted learners in it.
async function canAuthor(specialistId, moduleId) {
  const [rows] = await pool.query(
    `SELECT 1 FROM module_skills ms
     JOIN user_skills us ON us.skill_id = ms.skill_id AND us.relation_type = 'teaches' AND us.user_id = ?
     JOIN learning_modules lm ON lm.id = ms.module_id AND lm.is_elevate_program = 1
     WHERE ms.module_id = ? AND ms.is_primary = 1
     UNION
     SELECT 1 FROM elevate_module_assignments
     WHERE specialist_id = ? AND module_id = ? AND assignment_status = 'assigned'
     LIMIT 1`,
    [specialistId, moduleId, specialistId, moduleId]
  );
  return rows.length > 0;
}

// ------------------------------------------------- activities (specialists)

function activityDto(row) {
  return {
    id: row.id,
    moduleId: row.module_id,
    prompt: row.prompt,
    file: fileMeta(row.file_original_name, row.file_size, row.file_mime_type),
    submitted: Number(row.submitted) || 0,
    rated: Number(row.rated) || 0,
  };
}

// The specialist's activities for a topic, with how many learners sent an
// output and how many are rated. (The admin building a module acts as them.)
async function listActivities(req, res) {
  const moduleId = Number(req.query.moduleId);
  if (!moduleId || !await canAuthor(req.user.id, moduleId)) return res.status(403).json({ success: false, message: "You don't teach this topic." });
  const [rows] = await pool.query(
    `SELECT a.*,
            (SELECT COUNT(*) FROM module_activity_answers x WHERE x.activity_id = a.id) AS submitted,
            (SELECT COUNT(*) FROM module_activity_answers x WHERE x.activity_id = a.id AND x.reviewed_at IS NOT NULL) AS rated
     FROM module_activities a
     WHERE a.module_id = ? AND a.specialist_id = ? AND a.activity_type = 'file'
     ORDER BY a.sort_order, a.id`,
    [moduleId, req.user.id]
  );
  res.json({ success: true, data: rows.map(activityDto) });
}

function readPrompt(body = {}) {
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return { error: 'Write what the learner should make and send.' };
  if (prompt.length > MAX_PROMPT) return { error: `Keep the instructions under ${MAX_PROMPT} characters.` };
  return { value: prompt };
}

// A new activity: instructions, and optionally a file to download first.
const createActivity = withUpload(async (req, res) => {
  const moduleId = Number(req.body?.moduleId);
  if (!moduleId || !await canAuthor(req.user.id, moduleId)) return res.status(403).json({ success: false, message: "You don't teach this topic." });
  const prompt = readPrompt(req.body);
  if (prompt.error) return res.status(400).json({ success: false, message: prompt.error });
  let file = null;
  if (req.file) {
    file = await checkActivityFile(req.file);
    if (!file) return res.status(400).json({ success: false, message: BAD_FILE });
  }
  const [[count]] = await pool.query(
    "SELECT COUNT(*) AS total, COALESCE(MAX(sort_order), 0) AS last FROM module_activities WHERE module_id = ? AND specialist_id = ? AND activity_type = 'file'",
    [moduleId, req.user.id]
  );
  if (Number(count.total) >= MAX_ACTIVITIES) return res.status(400).json({ success: false, message: `A module can have up to ${MAX_ACTIVITIES} activities.` });
  const [result] = await pool.query(
    `INSERT INTO module_activities
       (module_id, specialist_id, activity_type, prompt, file_storage_name, file_original_name, file_mime_type, file_size, sort_order)
     VALUES (?, ?, 'file', ?, ?, ?, ?, ?, ?)`,
    [moduleId, req.user.id, prompt.value, file?.storageName || null, file?.originalName || null, file?.mimeType || null, file?.size || null, Number(count.last) + 1]
  );
  req.keepUpload = Boolean(file);
  await resetPostTestOpening(moduleId);
  await logActivity({ userId: req.actingAdmin?.id || req.user.id, action: 'activity_created', moduleId, targetUserId: req.actingAdmin ? req.user.id : null, details: prompt.value.slice(0, 120) });
  res.status(201).json({ success: true, message: 'Activity added.', data: { id: result.insertId } });
});

async function findOwnActivity(req) {
  const [rows] = await pool.query("SELECT * FROM module_activities WHERE id = ? AND specialist_id = ? AND activity_type = 'file'", [req.params.activityId, req.user.id]);
  return rows[0] || null;
}

// Changes the instructions. A new file replaces the old one; removeFile=1 drops
// it; otherwise the file stays. Outputs learners already sent are kept.
const updateActivity = withUpload(async (req, res) => {
  const activity = await findOwnActivity(req);
  if (!activity) return res.status(404).json({ success: false, message: 'Activity not found.' });
  const prompt = readPrompt(req.body);
  if (prompt.error) return res.status(400).json({ success: false, message: prompt.error });
  let file = activity.file_storage_name
    ? { storageName: activity.file_storage_name, originalName: activity.file_original_name, mimeType: activity.file_mime_type, size: activity.file_size }
    : null;
  if (req.file) {
    file = await checkActivityFile(req.file);
    if (!file) return res.status(400).json({ success: false, message: BAD_FILE });
  } else if (req.body?.removeFile === '1') {
    file = null;
  }
  await pool.query(
    'UPDATE module_activities SET prompt = ?, file_storage_name = ?, file_original_name = ?, file_mime_type = ?, file_size = ? WHERE id = ?',
    [prompt.value, file?.storageName || null, file?.originalName || null, file?.mimeType || null, file?.size || null, activity.id]
  );
  req.keepUpload = Boolean(req.file && file);
  await resetPostTestOpening(activity.module_id);
  if (activity.file_storage_name && activity.file_storage_name !== file?.storageName) await removeActivityFile(activity.file_storage_name);
  res.json({ success: true, message: 'Activity saved.' });
});

// Removes the activity and the outputs sent to it (rated ones leave the portfolios too).
async function deleteActivity(req, res) {
  const activity = await findOwnActivity(req);
  if (!activity) return res.status(404).json({ success: false, message: 'Activity not found.' });
  const [answers] = await pool.query('SELECT file_storage_name FROM module_activity_answers WHERE activity_id = ? AND file_storage_name IS NOT NULL', [activity.id]);
  await pool.query('DELETE FROM module_activities WHERE id = ?', [activity.id]);
  await resetPostTestOpening(activity.module_id);
  await Promise.all([activity.file_storage_name, ...answers.map((row) => row.file_storage_name)].map(removeActivityFile));
  res.json({ success: true, message: 'Activity removed.' });
}

// The learner is (or was, if completed) accepted by this specialist on the topic.
async function acceptedLearner(specialistId, moduleId, beneficiaryId) {
  const [rows] = await pool.query(
    `SELECT u.full_name FROM elevate_module_assignments a JOIN users u ON u.id = a.beneficiary_id
     WHERE a.specialist_id = ? AND a.module_id = ? AND a.beneficiary_id = ? AND a.assignment_status = 'assigned'`,
    [specialistId, moduleId, beneficiaryId]
  );
  return rows[0] || null;
}

function outputDto(row) {
  return row.answer_id ? {
    id: row.answer_id,
    file: fileMeta(row.answer_file_name, row.answer_file_size, row.answer_file_type),
    submittedAt: row.submitted_at,
    feedback: row.feedback || '',
    rubric: rubricOf(row),
    ratedAt: row.reviewed_at,
  } : null;
}

const OUTPUTS_SQL = `
  SELECT act.id, act.prompt, act.file_original_name, act.file_size, act.file_mime_type,
         ans.id AS answer_id, ans.file_original_name AS answer_file_name, ans.file_size AS answer_file_size,
         ans.file_mime_type AS answer_file_type, ans.submitted_at, ans.feedback,
         ans.rubric_content, ans.rubric_completeness, ans.rubric_effort, ans.reviewed_at, ans.portfolio_hidden
  FROM module_activities act
  LEFT JOIN module_activity_answers ans ON ans.activity_id = act.id AND ans.beneficiary_id = ?
  WHERE act.module_id = ? AND act.specialist_id = ? AND act.activity_type = 'file'
  ORDER BY act.sort_order, act.id`;

// One learner's outputs for the specialist to rate.
async function learnerOutputs(req, res) {
  const moduleId = Number(req.query.moduleId);
  const beneficiaryId = Number(req.query.beneficiaryId);
  const learner = await acceptedLearner(req.user.id, moduleId, beneficiaryId);
  if (!learner) return res.status(404).json({ success: false, message: 'This learner is not in your topic.' });
  const [rows] = await pool.query(OUTPUTS_SQL, [beneficiaryId, moduleId, req.user.id]);
  res.json({
    success: true,
    data: {
      learnerName: learner.full_name,
      activities: rows.map((row) => ({
        id: row.id, prompt: row.prompt, file: fileMeta(row.file_original_name, row.file_size, row.file_mime_type), output: outputDto(row),
      })),
    },
  });
}

// The specialist rates an output (or changes the rating). It then shows in
// the learner's portfolio.
async function rateOutput(req, res) {
  const rubric = readRubric(req.body?.rubric);
  if (rubric.error) return res.status(400).json({ success: false, message: rubric.error });
  const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';
  if (feedback.length > MAX_FEEDBACK) return res.status(400).json({ success: false, message: `Keep your comment under ${MAX_FEEDBACK} characters.` });
  const [[answer]] = await pool.query(
    `SELECT ans.id, ans.beneficiary_id, ans.reviewed_at, act.module_id, act.prompt, lm.title
     FROM module_activity_answers ans
     JOIN module_activities act ON act.id = ans.activity_id AND act.specialist_id = ? AND act.activity_type = 'file'
     JOIN learning_modules lm ON lm.id = act.module_id
     WHERE ans.id = ?`,
    [req.user.id, req.params.answerId]
  );
  if (!answer || !await acceptedLearner(req.user.id, answer.module_id, answer.beneficiary_id)) {
    return res.status(404).json({ success: false, message: 'Output not found.' });
  }
  await pool.query(
    'UPDATE module_activity_answers SET feedback = ?, rubric_content = ?, rubric_completeness = ?, rubric_effort = ?, reviewed_at = NOW() WHERE id = ?',
    [feedback || null, ...rubric.value, answer.id]
  );
  await resetPostTestOpening(answer.module_id, answer.beneficiary_id);
  const total = rubric.value.reduce((sum, score) => sum + score, 0);
  await logActivity({ userId: req.user.id, action: 'answer_reviewed', moduleId: answer.module_id, targetUserId: answer.beneficiary_id, details: `Rubric ${total} of 12` });
  const [[me]] = await pool.query('SELECT full_name FROM users WHERE id = ?', [req.user.id]);
  await notify(req.app, answer.beneficiary_id, {
    kind: 'rated', moduleId: answer.module_id, moduleTitle: answer.title, senderName: me.full_name, link: `/modules/${answer.module_id}`,
    body: `${me.full_name} ${answer.reviewed_at ? 'changed the rating of' : 'rated'} your output in ${answer.title} (${total} of 12). It's in your portfolio.`,
  });
  res.json({ success: true, message: answer.reviewed_at ? 'Rating updated.' : 'Rated. It’s now in their portfolio.' });
}

// Each learner's activity counts on the specialist's topics: { "moduleId-beneficiaryId": counts }.
async function activityCountsFor(specialistId) {
  const [rows] = await pool.query(
    `SELECT a.module_id, a.beneficiary_id, COUNT(act.id) AS total, COUNT(ans.id) AS submitted,
            SUM(ans.id IS NOT NULL AND ans.reviewed_at IS NULL) AS to_rate
     FROM elevate_module_assignments a
     JOIN module_activities act ON act.module_id = a.module_id AND act.specialist_id = a.specialist_id AND act.activity_type = 'file'
     LEFT JOIN module_activity_answers ans ON ans.activity_id = act.id AND ans.beneficiary_id = a.beneficiary_id
     WHERE a.specialist_id = ? AND a.assignment_status = 'assigned'
     GROUP BY a.module_id, a.beneficiary_id`,
    [specialistId]
  );
  return new Map(rows.map((row) => [`${row.module_id}-${row.beneficiary_id}`, {
    total: Number(row.total) || 0, submitted: Number(row.submitted) || 0, toRate: Number(row.to_rate) || 0,
  }]));
}

// The specialist's learners on each topic (test scores, face-to-face hours, a
// recommendation they asked for), and how many test questions each topic has.
async function specialistSummary(req, res) {
  const [questionCounts] = await pool.query(
    `SELECT module_id, ${KIND_COUNTS_SQL('q')} FROM module_test_questions q WHERE specialist_id = ? GROUP BY module_id`,
    [req.user.id]
  );
  const [attempts] = await pool.query(
    'SELECT module_id, beneficiary_id, test_kind, score, total, taken_at FROM module_test_attempts WHERE specialist_id = ?',
    [req.user.id]
  );
  const attemptOf = (item, kind) => attemptDto(attempts.find((attempt) => Number(attempt.module_id) === item.moduleId
    && Number(attempt.beneficiary_id) === item.beneficiaryId && attempt.test_kind === kind));
  const [recommendations] = await pool.query(
    'SELECT id, module_id, beneficiary_id, status, note, body, requested_at, written_at FROM career_recommendations WHERE specialist_id = ?',
    [req.user.id]
  );
  const recommendationOf = (item) => {
    const found = recommendations.find((row) => Number(row.module_id) === item.moduleId && Number(row.beneficiary_id) === item.beneficiaryId);
    return found ? { id: found.id, status: found.status, note: found.note || '', body: found.body || '', requestedAt: found.requested_at, writtenAt: found.written_at } : null;
  };
  const learners = await loadFaceToFace({ specialistId: req.user.id });
  const activities = await activityCountsFor(req.user.id);
  res.json({
    success: true,
    data: {
      learners: learners.map((item) => ({
        moduleId: item.moduleId,
        beneficiaryId: item.beneficiaryId,
        faceToFace: item,
        preTest: attemptOf(item, 'pre'),
        postTest: attemptOf(item, 'post'),
        recommendation: recommendationOf(item),
        activities: activities.get(`${item.moduleId}-${item.beneficiaryId}`) || { total: 0, submitted: 0, toRate: 0 },
      })),
      // moduleId → { pre, post }: how many questions each test has.
      testQuestionCounts: Object.fromEntries(kindCounts(questionCounts)),
    },
  });
}

// ---------------------------------------------------------------- learners

async function learnerAssignment(beneficiaryId, moduleId) {
  const [rows] = await pool.query(
    `SELECT a.specialist_id, specialist.full_name AS specialist_name, specialist.avatar_url AS specialist_avatar,
            lm.id, lm.slug, lm.title, lm.phase, lm.description, lm.competencies, lm.topics, lm.hours,
            sm.title AS module_title, sm.overview AS module_overview, sm.hours AS module_hours,
            cert.id AS certificate_id, cert.issued_at AS certificate_issued_at,
            cert.file_storage_name IS NOT NULL AS certificate_has_file, issuer.full_name AS certificate_issuer,
            (SELECT c.id FROM conversations c WHERE c.module_id = a.module_id
               AND c.user_a_id = LEAST(a.beneficiary_id, a.specialist_id)
               AND c.user_b_id = GREATEST(a.beneficiary_id, a.specialist_id)) AS conversation_id
     FROM elevate_module_assignments a
     JOIN learning_modules lm ON lm.id = a.module_id
     JOIN users specialist ON specialist.id = a.specialist_id
     LEFT JOIN specialist_modules sm ON sm.topic_id = a.module_id AND sm.specialist_id = a.specialist_id
     LEFT JOIN module_certificates cert ON cert.user_id = a.beneficiary_id AND cert.module_id = a.module_id
     LEFT JOIN users issuer ON issuer.id = cert.issued_by
     WHERE a.beneficiary_id = ? AND a.module_id = ? AND a.assignment_status = 'assigned'`,
    [beneficiaryId, moduleId]
  );
  return rows[0] || null;
}

// What the module page shows about the pre-test and post-test. The questions
// (without the correct choices) are sent only when a test can be taken now;
// the correct answers only after the post-test. null when there's no test.
async function learnerTestView(beneficiaryId, assignment, faceToFace, completed) {
  const state = await loadTestState(beneficiaryId, assignment.id, assignment.specialist_id);
  const counts = { pre: state.questions.pre.length, post: state.questions.post.length };
  if (!counts.pre && !counts.post && !state.pre && !state.post) return null;
  const preOpen = !completed && !state.pre && counts.pre > 0;
  const postOpen = !completed && Boolean(state.pre) && !state.post && counts.post > 0
    && Boolean(faceToFace?.activitiesApproved) && Boolean(faceToFace?.postTestOpened);
  const open = preOpen ? 'pre' : postOpen ? 'post' : null;
  return {
    counts,
    pre: attemptDto(state.pre),
    post: attemptDto(state.post),
    testedOut: testedOut(state.pre),
    preOpen,
    postOpen,
    // The questions of the test that can be taken now.
    questions: open ? state.questions[open].map(({ id, prompt, options }) => ({ id, prompt, options })) : [],
    review: state.post ? attemptReview(state.post) : null,
  };
}

// After a topic is completed: the one topic to go to next. A topic in progress
// comes first, then one they can apply to, one waiting to be accepted, then
// the rest of their plan, each in curriculum order. null when nothing is left.
const NEXT_ORDER = ['assigned', 'suggested', 'pending', 'queued', 'waiting'];
async function nextTopicFor(beneficiaryId, finishedModuleId) {
  const [rows] = await pool.query(
    `SELECT a.module_id, a.assignment_status, lm.title, s.full_name AS specialist_name
     FROM elevate_module_assignments a
     JOIN learning_modules lm ON lm.id = a.module_id
     LEFT JOIN users s ON s.id = a.specialist_id
     LEFT JOIN module_certificates cert ON cert.user_id = a.beneficiary_id AND cert.module_id = a.module_id
     WHERE a.beneficiary_id = ? AND a.module_id <> ? AND cert.id IS NULL
       AND a.assignment_status IN (?)
     ORDER BY FIELD(a.assignment_status, ?), lm.sort_order, lm.id
     LIMIT 1`,
    [beneficiaryId, finishedModuleId, NEXT_ORDER, NEXT_ORDER]
  );
  const row = rows[0];
  return row ? { id: row.module_id, title: row.title, status: row.assignment_status, specialist: row.specialist_name || null } : null;
}

// The specialist's upcoming face-to-face sessions on the topic, and whether
// this learner said they'll attend (joined).
async function upcomingTopicSessions(beneficiaryId, moduleId, specialistId) {
  const [rows] = await pool.query(
    `SELECT ms.id, ms.starts_at, ms.ends_at, ms.meeting_link, ms.seats,
            (SELECT COUNT(*) FROM module_session_attendees sa WHERE sa.session_id = ms.id) AS joined_count,
            EXISTS (SELECT 1 FROM module_session_attendees mine WHERE mine.session_id = ms.id AND mine.beneficiary_id = ?) AS joined
     FROM module_sessions ms
     WHERE ms.module_id = ? AND ms.specialist_id = ? AND ms.is_open = 1 AND ms.status = 'confirmed' AND ms.starts_at > NOW()
     ORDER BY ms.starts_at`,
    [beneficiaryId, moduleId, specialistId]
  );
  return rows.map((row) => {
    const seats = row.seats === null ? null : Number(row.seats);
    const joinedCount = Number(row.joined_count);
    return {
      moduleSessionId: row.id, startsAt: row.starts_at, endsAt: row.ends_at, place: row.meeting_link,
      seats, joinedCount, joined: Boolean(Number(row.joined)), full: seats !== null && joinedCount >= seats,
    };
  });
}

// The module page: the topic, the learner's tests, and the specialist's
// upcoming face-to-face sessions (none once completed, or for online-only learners).
async function learnerModule(req, res) {
  const assignment = await learnerAssignment(req.user.id, Number(req.params.moduleId));
  if (!assignment) return res.status(403).json({ success: false, message: 'This module opens once a specialist accepts your application.' });
  const completed = Boolean(assignment.certificate_id);
  const [faceToFace = null] = await loadFaceToFace({ beneficiaryId: req.user.id, moduleId: assignment.id });
  const sessions = completed || faceToFace?.onlineOnly ? [] : await upcomingTopicSessions(req.user.id, assignment.id, assignment.specialist_id);
  const [activityRows] = await pool.query(OUTPUTS_SQL, [req.user.id, assignment.id, assignment.specialist_id]);
  res.json({
    success: true,
    data: {
      // The specialist's own module for the topic (title, overview, hours), with
      // the training-design topic as the fallback.
      module: {
        id: assignment.id,
        slug: assignment.slug,
        title: assignment.module_title || assignment.title,
        topic: assignment.title,
        phase: assignment.phase,
        description: assignment.module_overview || assignment.description,
        hours: assignment.module_hours || assignment.hours,
        competencies: parseGoals(assignment.competencies),
        topics: parseGoals(assignment.topics),
      },
      specialist: { id: assignment.specialist_id, name: assignment.specialist_name, avatar: assignment.specialist_avatar || null },
      conversationId: assignment.conversation_id,
      completed,
      certificate: completed ? {
        id: assignment.certificate_id,
        issuedAt: assignment.certificate_issued_at,
        issuedBy: assignment.certificate_issuer || assignment.specialist_name,
        hasFile: Boolean(Number(assignment.certificate_has_file)),
      } : null,
      nextTopic: completed ? await nextTopicFor(req.user.id, assignment.id) : null,
      test: await learnerTestView(req.user.id, assignment, faceToFace, completed),
      faceToFace,
      sessions,
      // With the materials: each activity and the learner's output, once sent.
      activities: activityRows.map((row) => ({
        id: row.id,
        prompt: row.prompt,
        file: fileMeta(row.file_original_name, row.file_size, row.file_mime_type),
        output: outputDto(row),
        hidden: Boolean(Number(row.portfolio_hidden)),
      })),
    },
  });
}

// The learner sends (or replaces) their output for an activity. Once it's
// rated it's final; it's in their portfolio.
const submitOutput = withUpload(async (req, res) => {
  const [[activity]] = await pool.query("SELECT * FROM module_activities WHERE id = ? AND activity_type = 'file'", [req.params.activityId]);
  const assignment = activity && await learnerAssignment(req.user.id, activity.module_id);
  if (!activity || !assignment || Number(assignment.specialist_id) !== Number(activity.specialist_id)) {
    return res.status(404).json({ success: false, message: 'Activity not found.' });
  }
  if (assignment.certificate_id) return res.status(409).json({ success: false, message: 'This topic is completed, so outputs can no longer change.' });
  // Like the materials, activities open once the pre-test is taken.
  const tests = await loadTestState(req.user.id, activity.module_id, activity.specialist_id);
  if (tests.questions.pre.length && !tests.pre) return res.status(409).json({ success: false, message: 'Take the pre-test first. The materials and activities open after it.' });
  if (!req.file) return res.status(400).json({ success: false, message: 'Choose the file of your output.' });
  const file = await checkActivityFile(req.file);
  if (!file) return res.status(400).json({ success: false, message: BAD_FILE });
  const [[previous]] = await pool.query(
    'SELECT file_storage_name, reviewed_at FROM module_activity_answers WHERE activity_id = ? AND beneficiary_id = ?',
    [activity.id, req.user.id]
  );
  if (previous?.reviewed_at) return res.status(409).json({ success: false, message: 'This output is already rated, so it can no longer be replaced.' });
  await pool.query(
    `INSERT INTO module_activity_answers
       (activity_id, beneficiary_id, file_storage_name, file_original_name, file_mime_type, file_size)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE file_storage_name = VALUES(file_storage_name), file_original_name = VALUES(file_original_name),
       file_mime_type = VALUES(file_mime_type), file_size = VALUES(file_size), attempts = attempts + 1, submitted_at = NOW()`,
    [activity.id, req.user.id, file.storageName, file.originalName, file.mimeType, file.size]
  );
  req.keepUpload = true;
  await resetPostTestOpening(activity.module_id, req.user.id);
  await removeActivityFile(previous?.file_storage_name);
  await recordLearningSession({ moduleId: activity.module_id, beneficiaryId: req.user.id, specialistId: activity.specialist_id, kind: 'activity' });
  await logActivity({ userId: req.user.id, action: 'activity_answered', moduleId: activity.module_id, targetUserId: activity.specialist_id, details: previous ? 'Output replaced' : 'Output sent' });
  const [[me]] = await pool.query('SELECT full_name FROM users WHERE id = ?', [req.user.id]);
  await notify(req.app, activity.specialist_id, {
    kind: 'submitted', moduleId: activity.module_id, moduleTitle: assignment.title, senderName: me.full_name, link: `/modules?tab=ongoing&topic=${activity.module_id}`,
    body: `${me.full_name} ${previous ? 'sent a new version of' : 'sent'} an output in ${assignment.title}. Rate it from their row in Modules.`,
  });
  res.json({ success: true, message: previous ? 'New version sent. Your specialist will rate it.' : 'Sent. Your specialist will rate it.' });
});

// The learner opened the module page: each visit counts as an online session.
async function learnerOpenedModule(req, res) {
  const assignment = await learnerAssignment(req.user.id, Number(req.params.moduleId));
  if (!assignment) return res.status(403).json({ success: false, message: 'This module opens once a specialist accepts your application.' });
  await recordModuleOpened({ moduleId: assignment.id, beneficiaryId: req.user.id, specialistId: assignment.specialist_id });
  res.json({ success: true });
}

// Each accepted topic, for the learner's module cards: face-to-face hours, and
// whether a test is waiting so the card's main button can say so.
async function learnerProgress(req, res) {
  const [questionRows] = await pool.query(
    `SELECT a.module_id, ${KIND_COUNTS_SQL('tq')} FROM elevate_module_assignments a
     JOIN module_test_questions tq ON tq.module_id = a.module_id AND tq.specialist_id = a.specialist_id
     WHERE a.beneficiary_id = ? AND a.assignment_status = 'assigned'
     GROUP BY a.module_id`,
    [req.user.id]
  );
  const [attemptRows] = await pool.query(
    `SELECT t.module_id, t.test_kind FROM module_test_attempts t
     JOIN elevate_module_assignments a ON a.beneficiary_id = t.beneficiary_id AND a.module_id = t.module_id
      AND a.specialist_id = t.specialist_id AND a.assignment_status = 'assigned'
     WHERE t.beneficiary_id = ?`,
    [req.user.id]
  );
  const countsBy = kindCounts(questionRows);
  const took = (moduleId, kind) => attemptRows.some((row) => Number(row.module_id) === moduleId && row.test_kind === kind);
  const topics = await loadFaceToFace({ beneficiaryId: req.user.id });
  res.json({
    success: true,
    data: Object.fromEntries(topics.map((item) => {
      const counts = countsBy.get(item.moduleId) || { pre: 0, post: 0 };
      return [item.moduleId, {
        faceToFace: item,
        preTestOpen: counts.pre > 0 && !took(item.moduleId, 'pre'),
        postTestOpen: counts.post > 0 && took(item.moduleId, 'pre') && !took(item.moduleId, 'post')
          && item.activitiesApproved && item.postTestOpened,
      }];
    })),
  });
}

module.exports = {
  withUpload,
  canAuthor,
  learnerAssignment,
  notify,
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
};
