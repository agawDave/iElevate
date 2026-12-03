const { pool } = require('../config/db');
const { logActivity } = require('../lib/activityLog');
const { recomputeAssignmentsForSpecialist } = require('../services/elevateAssignmentService');
const { phaseAllowsSql, parseGoals } = require('../lib/programPhases');

// Specialists create their own module for each ELEVATE topic they teach; the
// admin approves it before beneficiaries can apply to them for that topic.
//   draft -> pending (sent to the admin) -> approved
// (The admin edits a module in the builder instead of sending it back; older
// modules may still be changes_requested, which the specialist resubmits.)
// The module's materials, activities and pre/post-test are linked by
// (topic, specialist), the same as before modules had an owner.

const LIMITS = { title: 160, overview: 2000, note: 1000, minOverview: 30, maxHours: 200 };
const REVIEW_STATUSES = ['pending', 'approved', 'changes_requested'];

function notify(app, userId, payload) {
  const io = app.get('io');
  if (io && userId) io.to(`user:${userId}`).emit('notification:new', payload);
}

// The specialist has the topic in their teaching plan, and may teach its phase
// (assigned to it, or the phase is open to every specialist).
async function teachesTopic(specialistId, topicId) {
  const [rows] = await pool.query(
    `SELECT 1 FROM module_skills ms
     JOIN user_skills us ON us.skill_id = ms.skill_id AND us.relation_type = 'teaches' AND us.user_id = ?
     JOIN learning_modules lm ON lm.id = ms.module_id AND lm.is_elevate_program = 1 AND lm.approval_status = 'approved'
     WHERE ms.module_id = ? AND ms.is_primary = 1 AND ${phaseAllowsSql('lm', Number(specialistId))}
     LIMIT 1`,
    [specialistId, topicId]
  );
  return rows.length > 0;
}

async function loadTopic(topicId) {
  const [[topic]] = await pool.query(
    `SELECT id, slug, title, phase, description, competencies, topics, hours FROM learning_modules
     WHERE id = ? AND is_elevate_program = 1 AND approval_status = 'approved'`,
    [topicId]
  );
  return topic || null;
}

// What the specialist has added to the module so far.
async function contentCounts(topicId, specialistId) {
  const [[row]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM module_resources WHERE module_id = ? AND uploaded_by = ?) AS materials,
       (SELECT COUNT(*) FROM module_test_questions WHERE module_id = ? AND specialist_id = ? AND test_kind = 'pre') AS pre_n,
       (SELECT COUNT(*) FROM module_test_questions WHERE module_id = ? AND specialist_id = ? AND test_kind = 'post') AS post_n,
       (SELECT COUNT(*) FROM module_activities WHERE module_id = ? AND specialist_id = ? AND activity_type = 'file') AS activities`,
    [topicId, specialistId, topicId, specialistId, topicId, specialistId, topicId, specialistId]
  );
  return {
    materials: Number(row.materials),
    testQuestions: { pre: Number(row.pre_n), post: Number(row.post_n) },
    activities: Number(row.activities),
  };
}

function moduleDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    topicId: row.topic_id,
    title: row.title,
    overview: row.overview,
    hours: Number(row.hours) || 0,
    status: row.status,
    reviewNote: row.review_note || '',
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    approvedAt: row.approved_at,
    updatedAt: row.updated_at,
  };
}

async function findModule(topicId, specialistId) {
  const [[row]] = await pool.query(
    'SELECT * FROM specialist_modules WHERE topic_id = ? AND specialist_id = ?',
    [topicId, specialistId]
  );
  return row || null;
}

// What still stops the module from being sent to the admin ([] = ready).
function missingForSubmit(module, counts) {
  const missing = [];
  if (!module?.title?.trim()) missing.push('a title');
  if ((module?.overview || '').trim().length < LIMITS.minOverview) missing.push('an overview of a sentence or more');
  if (!counts.materials) missing.push('at least one material');
  if (!counts.testQuestions.pre) missing.push('the pre-test questions');
  if (!counts.testQuestions.post) missing.push('the post-test questions');
  return missing;
}

function readFields(body = {}) {
  const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
  const overview = typeof body.overview === 'string' ? body.overview.trim() : '';
  const hours = Number(body.hours);
  if (!title) return { error: 'Give your module a title.' };
  if (title.length > LIMITS.title) return { error: `Keep the title under ${LIMITS.title} characters.` };
  if (overview.length > LIMITS.overview) return { error: `Keep the overview under ${LIMITS.overview} characters.` };
  if (!Number.isInteger(hours) || hours < 1 || hours > LIMITS.maxHours) return { error: `Hours must be a whole number from 1 to ${LIMITS.maxHours}.` };
  return { value: { title, overview, hours } };
}

async function requireSpecialist(req, res) {
  const [[me]] = await pool.query("SELECT user_type, role FROM users WHERE id = ? AND status = 'active'", [req.user.id]);
  if (!me || me.user_type !== 'specialist' || ['admin', 'moderator'].includes(me.role)) {
    res.status(403).json({ success: false, message: 'Only specialists create modules.' });
    return false;
  }
  return true;
}

// ------------------------------------------------------------- specialists

// The create / edit page: the topic from the training design, the module so
// far, and what has been added to it.
async function getMyModule(req, res) {
  if (!await requireSpecialist(req, res)) return;
  const topicId = Number(req.params.topicId);
  const topic = await loadTopic(topicId);
  if (!topic) return res.status(404).json({ success: false, message: 'That ELEVATE topic was not found.' });
  const [module, teaches, counts] = await Promise.all([
    findModule(topicId, req.user.id),
    teachesTopic(req.user.id, topicId),
    contentCounts(topicId, req.user.id),
  ]);
  if (!module && !teaches) {
    return res.status(403).json({ success: false, message: req.actingAdmin ? 'This specialist doesn’t teach this topic.' : 'Add this topic to your teaching plan first.' });
  }
  let specialist = null;
  if (req.actingAdmin) {
    const [[row]] = await pool.query('SELECT id, full_name, avatar_url FROM users WHERE id = ?', [req.user.id]);
    specialist = { id: row.id, name: row.full_name, avatar: row.avatar_url || null };
  }
  res.json({
    success: true,
    data: {
      topic: {
        id: topic.id, slug: topic.slug, title: topic.title, phase: topic.phase, description: topic.description, hours: Number(topic.hours) || 0,
        competencies: parseGoals(topic.competencies), topics: parseGoals(topic.topics),
      },
      module: moduleDto(module),
      counts,
      teaches,
      missing: missingForSubmit(module, counts),
      // Set when the admin is building this module for the specialist.
      specialist,
    },
  });
}

// Creates the module (as a draft) or saves changes to it. An approved module
// stays approved; one waiting for the admin keeps waiting.
async function saveMyModule(req, res) {
  if (!await requireSpecialist(req, res)) return;
  const topicId = Number(req.params.topicId);
  if (!await loadTopic(topicId)) return res.status(404).json({ success: false, message: 'That ELEVATE topic was not found.' });
  if (!await teachesTopic(req.user.id, topicId)) {
    return res.status(403).json({ success: false, message: req.actingAdmin ? 'This specialist doesn’t teach this topic.' : 'Add this topic to your teaching plan first.' });
  }
  const fields = readFields(req.body);
  if (fields.error) return res.status(400).json({ success: false, message: fields.error });
  const { title, overview, hours } = fields.value;
  const existing = await findModule(topicId, req.user.id);
  await pool.query(
    `INSERT INTO specialist_modules (topic_id, specialist_id, title, overview, hours)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE title = VALUES(title), overview = VALUES(overview), hours = VALUES(hours)`,
    [topicId, req.user.id, title, overview, hours]
  );
  const module = await findModule(topicId, req.user.id);
  let message = existing ? 'Saved.' : 'Module created. Add your materials and the pre/post-test, then submit it for approval.';
  if (req.actingAdmin && !existing) message = 'Module created. Add the materials and the pre/post-test, then publish it.';
  res.json({ success: true, message, data: moduleDto(module) });
}

// The admin built (or finished) the module for the specialist: it is approved
// at once, with no review step. Same requirements as submitting.
async function publishModule(req, res) {
  if (!req.actingAdmin) return res.status(403).json({ success: false, message: 'Only the admin publishes a module directly. Submit it for approval instead.' });
  if (!await requireSpecialist(req, res)) return;
  const topicId = Number(req.params.topicId);
  const topic = await loadTopic(topicId);
  if (!topic) return res.status(404).json({ success: false, message: 'That ELEVATE topic was not found.' });
  if (!await teachesTopic(req.user.id, topicId)) return res.status(403).json({ success: false, message: 'This specialist doesn’t teach this topic.' });
  const module = await findModule(topicId, req.user.id);
  if (!module) return res.status(400).json({ success: false, message: 'Save the module first.' });
  if (module.status === 'approved') return res.status(409).json({ success: false, message: 'This module is already approved.' });
  const missing = missingForSubmit(module, await contentCounts(topicId, req.user.id));
  if (missing.length) {
    return res.status(400).json({ success: false, message: `Before publishing, add ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, data: { missing } });
  }
  const [result] = await pool.query(
    `UPDATE specialist_modules
     SET status = 'approved', review_note = NULL, reviewed_by = ?, reviewed_at = NOW(), approved_at = NOW(),
         submitted_at = COALESCE(submitted_at, NOW())
     WHERE id = ? AND status <> 'approved'`,
    [req.actingAdmin.id, module.id]
  );
  if (!result.affectedRows) return res.status(409).json({ success: false, message: 'This module changed in the meantime. Reload the page.' });
  await logActivity({ userId: req.actingAdmin.id, action: 'module_approved', moduleId: topicId, targetUserId: req.user.id, details: module.title });
  notify(req.app, req.user.id, {
    type: 'module_review',
    kind: 'approved',
    moduleId: topicId,
    moduleTitle: module.title,
    senderName: 'Admin',
    link: `/teach/${topicId}`,
    body: `The admin set up your module “${module.title}” and published it. Beneficiaries can now apply to you for ${topic.title}, and you can keep editing it.`,
  });
  res.json({ success: true, message: 'Published. Beneficiaries can now apply to this specialist for this topic.', data: moduleDto(await findModule(topicId, req.user.id)) });
  recomputeAssignmentsForSpecialist().catch((error) => console.error('Recompute after module publish failed:', error.message));
}

// Sends the module to the admin.
async function submitMyModule(req, res) {
  if (!await requireSpecialist(req, res)) return;
  const topicId = Number(req.params.topicId);
  const topic = await loadTopic(topicId);
  if (!topic) return res.status(404).json({ success: false, message: 'That ELEVATE topic was not found.' });
  if (!await teachesTopic(req.user.id, topicId)) return res.status(403).json({ success: false, message: 'Add this topic to your teaching plan first.' });
  const module = await findModule(topicId, req.user.id);
  if (!module) return res.status(400).json({ success: false, message: 'Create your module first.' });
  if (module.status === 'approved') return res.status(409).json({ success: false, message: 'This module is already approved.' });
  if (module.status === 'pending') return res.status(409).json({ success: false, message: 'This module is already waiting for the admin.' });
  const missing = missingForSubmit(module, await contentCounts(topicId, req.user.id));
  if (missing.length) {
    return res.status(400).json({ success: false, message: `Before submitting, add ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, data: { missing } });
  }
  const [result] = await pool.query(
    `UPDATE specialist_modules SET status = 'pending', submitted_at = NOW()
     WHERE id = ? AND status IN ('draft', 'changes_requested')`,
    [module.id]
  );
  if (!result.affectedRows) return res.status(409).json({ success: false, message: 'This module changed in the meantime. Reload the page.' });
  await logActivity({ userId: req.user.id, action: 'module_submitted', moduleId: topicId, details: module.title });
  const [admins] = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'moderator') AND status = 'active'");
  admins.forEach((admin) => notify(req.app, admin.id, { type: 'module_submitted', moduleId: topicId }));
  res.json({ success: true, message: 'Sent to the admin for approval. You can keep adding materials while you wait.', data: moduleDto(await findModule(topicId, req.user.id)) });
}

// -------------------------------------------------------------------- admin

function searchTerm(query) {
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  return q ? `%${q.replace(/[\\%_]/g, (match) => `\\${match}`)}%` : '';
}

// Specialists' modules by review status (drafts aren't sent yet, so they
// don't show). Counts for the tabs follow the search.
async function listModulesForReview(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 20));
  const where = ["sm.status <> 'draft'"];
  const params = [];
  const like = searchTerm(req.query);
  if (like) {
    where.push('(sm.title LIKE ? OR lm.title LIKE ? OR u.full_name LIKE ?)');
    params.push(like, like, like);
  }
  const tabWhere = where.join(' AND ');
  const tabParams = [...params];
  const status = REVIEW_STATUSES.includes(req.query.status) ? req.query.status : 'pending';
  where.push('sm.status = ?');
  params.push(status);
  const whereSql = where.join(' AND ');
  const from = `FROM specialist_modules sm
     JOIN learning_modules lm ON lm.id = sm.topic_id
     JOIN users u ON u.id = sm.specialist_id`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} WHERE ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT sm.id, sm.topic_id, sm.title, sm.overview, sm.hours, sm.status, sm.review_note,
            sm.submitted_at, sm.reviewed_at, sm.approved_at,
            lm.title AS topic_title, lm.phase, lm.slug,
            u.id AS specialist_id, u.full_name AS specialist_name, u.avatar_url AS specialist_avatar,
            (SELECT COUNT(*) FROM module_resources r WHERE r.module_id = sm.topic_id AND r.uploaded_by = sm.specialist_id) AS materials,
            (SELECT COUNT(*) FROM module_test_questions q WHERE q.module_id = sm.topic_id AND q.specialist_id = sm.specialist_id AND q.test_kind = 'pre') AS pre_n,
            (SELECT COUNT(*) FROM module_test_questions q WHERE q.module_id = sm.topic_id AND q.specialist_id = sm.specialist_id AND q.test_kind = 'post') AS post_n
     ${from}
     WHERE ${whereSql}
     ORDER BY ${status === 'pending' ? 'sm.submitted_at ASC' : 'COALESCE(sm.reviewed_at, sm.submitted_at) DESC'}, sm.id
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  const [[counts]] = await pool.query(
    `SELECT SUM(sm.status = 'pending') AS pending, SUM(sm.status = 'approved') AS approved,
            SUM(sm.status = 'changes_requested') AS changes_requested
     ${from} WHERE ${tabWhere}`,
    tabParams
  );
  res.json({
    success: true,
    data: rows.map((row) => ({
      id: row.id,
      topicId: row.topic_id,
      title: row.title,
      overview: row.overview,
      hours: Number(row.hours) || 0,
      status: row.status,
      reviewNote: row.review_note || '',
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
      topicTitle: row.topic_title,
      phase: row.phase,
      slug: row.slug,
      specialist: { id: row.specialist_id, name: row.specialist_name, avatar: row.specialist_avatar || null },
      counts: { materials: Number(row.materials), testQuestions: { pre: Number(row.pre_n), post: Number(row.post_n) } },
    })),
    pagination: { page, pageSize, total: Number(total), totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)) },
    counts: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value) || 0])),
  });
}

// One module with everything the admin reviews: overview, materials and the test.
async function getModuleForReview(req, res) {
  const [[row]] = await pool.query(
    `SELECT sm.*, lm.title AS topic_title, lm.phase, lm.slug, lm.hours AS topic_hours,
            u.full_name AS specialist_name, u.avatar_url AS specialist_avatar, u.email AS specialist_email,
            reviewer.full_name AS reviewer_name
     FROM specialist_modules sm
     JOIN learning_modules lm ON lm.id = sm.topic_id
     JOIN users u ON u.id = sm.specialist_id
     LEFT JOIN users reviewer ON reviewer.id = sm.reviewed_by
     WHERE sm.id = ?`,
    [req.params.moduleId]
  );
  if (!row) return res.status(404).json({ success: false, message: 'Module not found.' });
  const [[materials], [[test]]] = await Promise.all([
    pool.query(
      `SELECT id, resource_type, title, original_filename, external_url FROM module_resources
       WHERE module_id = ? AND uploaded_by = ? ORDER BY sort_order, id`,
      [row.topic_id, row.specialist_id]
    ),
    pool.query(
      `SELECT SUM(test_kind = 'pre') AS pre_n, SUM(test_kind = 'post') AS post_n FROM module_test_questions WHERE module_id = ? AND specialist_id = ?`,
      [row.topic_id, row.specialist_id]
    ),
  ]);
  res.json({
    success: true,
    data: {
      ...moduleDto(row),
      topicTitle: row.topic_title,
      phase: row.phase,
      slug: row.slug,
      topicHours: Number(row.topic_hours) || 0,
      reviewerName: row.reviewer_name || null,
      specialist: { id: row.specialist_id, name: row.specialist_name, avatar: row.specialist_avatar || null, email: row.specialist_email },
      materials: materials.map((item) => ({ id: item.id, type: item.resource_type, title: item.title, fileName: item.original_filename, url: item.external_url })),
      testQuestions: { pre: Number(test.pre_n) || 0, post: Number(test.post_n) || 0 },
    },
  });
}

// The admin approves a module waiting for review. There's no sending it back:
// the admin fixes what's needed in the module builder, then approves.
// (Modules sent back before this still show the note and can be resubmitted.)
async function reviewSpecialistModule(req, res) {
  if (req.body?.status !== 'approved') return res.status(400).json({ success: false, message: 'Edit the module yourself, then approve it.' });
  const [[module]] = await pool.query(
    `SELECT sm.id, sm.topic_id, sm.specialist_id, sm.title, sm.status, lm.title AS topic_title
     FROM specialist_modules sm JOIN learning_modules lm ON lm.id = sm.topic_id WHERE sm.id = ?`,
    [req.params.moduleId]
  );
  if (!module) return res.status(404).json({ success: false, message: 'Module not found.' });
  const [result] = await pool.query(
    `UPDATE specialist_modules
     SET status = 'approved', review_note = NULL, reviewed_by = ?, reviewed_at = NOW(), approved_at = NOW()
     WHERE id = ? AND status = 'pending'`,
    [req.user.id, module.id]
  );
  if (!result.affectedRows) return res.status(409).json({ success: false, message: 'This module is no longer waiting for review.' });

  await logActivity({
    userId: req.user.id,
    action: 'module_approved',
    moduleId: module.topic_id,
    targetUserId: module.specialist_id,
    details: module.title,
  });
  notify(req.app, module.specialist_id, {
    type: 'module_review',
    kind: 'approved',
    moduleId: module.topic_id,
    moduleTitle: module.title,
    senderName: 'Admin',
    link: '/modules',
    body: `Your module “${module.title}” was approved. Beneficiaries can now apply to you for ${module.topic_title}.`,
  });
  res.json({ success: true, message: 'Module approved' });

  // A newly approved module can be the best fit for beneficiaries who were
  // waiting for this topic, so their matches are brought up to date.
  recomputeAssignmentsForSpecialist().catch((error) => console.error('Recompute after module approval failed:', error.message));
}

// The specialists who teach a topic, with their module for it if they have
// one, so the admin can pick whose module to build.
async function listTopicSpecialists(req, res) {
  const topicId = Number(req.params.topicId);
  const topic = await loadTopic(topicId);
  if (!topic) return res.status(404).json({ success: false, message: 'That ELEVATE topic was not found.' });
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.avatar_url, sm.title, sm.status,
            (SELECT COUNT(*) FROM module_resources r WHERE r.module_id = ? AND r.uploaded_by = u.id) AS materials,
            (SELECT COUNT(*) FROM module_test_questions q WHERE q.module_id = ? AND q.specialist_id = u.id AND q.test_kind = 'pre') AS pre_n,
            (SELECT COUNT(*) FROM module_test_questions q WHERE q.module_id = ? AND q.specialist_id = u.id AND q.test_kind = 'post') AS post_n
     FROM users u
     LEFT JOIN specialist_modules sm ON sm.topic_id = ? AND sm.specialist_id = u.id
     WHERE u.user_type = 'specialist' AND u.status = 'active' AND u.role NOT IN ('admin', 'moderator')
       AND EXISTS (
         SELECT 1 FROM module_skills ms
         JOIN user_skills us ON us.skill_id = ms.skill_id AND us.relation_type = 'teaches' AND us.user_id = u.id
         WHERE ms.module_id = ? AND ms.is_primary = 1
       )
       AND EXISTS (SELECT 1 FROM learning_modules lm WHERE lm.id = ${Number(topicId)} AND ${phaseAllowsSql('lm', 'u.id')})
     ORDER BY u.full_name`,
    [topicId, topicId, topicId, topicId, topicId]
  );
  res.json({
    success: true,
    data: {
      topic: { id: topic.id, title: topic.title, phase: topic.phase },
      specialists: rows.map((row) => ({
        id: row.id,
        name: row.full_name,
        avatar: row.avatar_url || null,
        module: row.status ? { title: row.title, status: row.status } : null,
        counts: { materials: Number(row.materials), testQuestions: { pre: Number(row.pre_n), post: Number(row.post_n) } },
      })),
    },
  });
}

module.exports = {
  getMyModule,
  saveMyModule,
  submitMyModule,
  publishModule,
  listTopicSpecialists,
  listModulesForReview,
  getModuleForReview,
  reviewSpecialistModule,
  LIMITS,
};
