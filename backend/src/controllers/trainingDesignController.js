const { pool } = require('../config/db');
const { logActivity } = require('../lib/activityLog');
const { phaseLabel, phaseNumber, parseGoals, parseCriteria, loadPhases, loadPhaseSpecialists, loadGoals, loadObjectiveQuestions } = require('../lib/programPhases');
const { recomputeAssignmentsForSpecialist } = require('../services/elevateAssignmentService');

// The admin (project leader) manages the ELEVATE training design by phase:
// each phase has a name and the year it was created, and holds the modules made
// for it. Every visible module of every phase is offered to beneficiaries (the
// pre-assessment asks its task) and can be picked by specialists, who then make
// their own module for it.

const MAX = { listItems: 20, listItem: 200, title: 190, description: 500, task: 200, note: 255, name: 120, goal: 150, goals: 12, objective: 1000, specific: 300, specifics: 15 };
const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many}`;

// Everything that ties a module (lm) to people besides learners: a specialist made a
// module, activities, materials or test questions for it, a certificate was issued,
// or beneficiaries were assessed on it. Deleting the module would delete all of that.
const OTHER_USE_SQL = `(
  (SELECT COUNT(*) FROM specialist_modules sm WHERE sm.topic_id = lm.id)
  + (SELECT COUNT(*) FROM module_certificates mc WHERE mc.module_id = lm.id)
  + (SELECT COUNT(*) FROM module_activities ma WHERE ma.module_id = lm.id)
  + (SELECT COUNT(*) FROM module_resources mr WHERE mr.module_id = lm.id AND mr.uploaded_by IS NOT NULL)
  + (SELECT COUNT(*) FROM module_test_questions mq WHERE mq.module_id = lm.id)
  + (SELECT COUNT(*) FROM elevate_skill_assessments sa JOIN module_skills used_ms ON used_ms.skill_id = sa.skill_id AND used_ms.module_id = lm.id)
)`;
const LEARNERS_SQL = `(SELECT COUNT(DISTINCT a.beneficiary_id) FROM elevate_module_assignments a
  WHERE a.module_id = lm.id AND a.assignment_status IN ('pending', 'assigned'))`;
// The training design's modules (not the old per-phase placeholder rows).
const DESIGN_MODULE = "lm.is_elevate_program = 1 AND lm.approval_status = 'approved'";

async function withTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    if (result?.refuse) {
      await connection.rollback();
      return result;
    }
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// What's offered changed: bring every beneficiary's matches up to date
// afterwards, without making the admin wait.
function rematchEveryone() {
  recomputeAssignmentsForSpecialist().catch((error) => console.error('Re-matching after a training design change failed:', error.message));
}

// A list typed one item per line (or sent as an array): trimmed, no blanks or repeats.
function readList(value, label) {
  const items = (Array.isArray(value) ? value : String(value || '').split('\n'))
    .map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : '')).filter(Boolean);
  const unique = [...new Set(items)];
  if (unique.length > MAX.listItems) return { error: `A module can have up to ${MAX.listItems} ${label}.` };
  if (unique.some((item) => item.length > MAX.listItem)) return { error: `Keep each of the ${label} under ${MAX.listItem} characters.` };
  return { value: unique.length ? JSON.stringify(unique) : null };
}

// What each answer means, [never, with help, on my own]: short and optional.
// Returns { value } (JSON, or null when all are blank) or { error }.
const MAX_CRITERION = 150;
function readCriteria(value, where) {
  if (value === null || value === undefined) return { value: null };
  if (!Array.isArray(value) || value.length !== 3) return { error: `${where}: send the three answer descriptions.` };
  const items = value.map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : ''));
  if (items.some((item) => item.length > MAX_CRITERION)) return { error: `${where}: keep each answer description under ${MAX_CRITERION} characters.` };
  return { value: items.some(Boolean) ? JSON.stringify(items) : null };
}

function slugify(text) {
  return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 150) || 'module';
}

// A month of the inclusive period, 'YYYY-MM' (stored as that month's first day).
function readMonth(value) {
  if (value === null || value === undefined || value === '') return { value: null };
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value));
  if (!match || Number(match[1]) < 2000 || Number(match[1]) > 2100) return { error: 'Choose the months of the inclusive period (2000 to 2100).' };
  return { value: `${match[0]}-01`, year: Number(match[1]) };
}

// A phase's details: title, status, planned hours, inclusive period (from and
// to month), main objective and specific objectives.
function readPhase(body) {
  const input = body || {};
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 3 || name.length > MAX.name) return { error: `Give the phase a title (3 to ${MAX.name} characters).` };
  const status = input.status === 'completed' ? 'completed' : 'ongoing';
  let hours = null;
  if (input.hours !== null && input.hours !== undefined && input.hours !== '') {
    hours = Number(input.hours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 5000) return { error: 'The number of hours must be a whole number from 1 to 5000, or empty.' };
  }
  const start = readMonth(input.periodStart);
  const end = readMonth(input.periodEnd);
  if (start.error || end.error) return { error: start.error || end.error };
  if (Boolean(start.value) !== Boolean(end.value)) return { error: 'Choose both months of the inclusive period (from and to), or neither.' };
  if (start.value && end.value < start.value) return { error: 'The inclusive period has to end on or after the month it starts.' };
  const mainObjective = typeof input.mainObjective === 'string' ? input.mainObjective.trim() : '';
  if (mainObjective.length > MAX.objective) return { error: `Keep the main objective under ${MAX.objective} characters.` };
  const specifics = (Array.isArray(input.specificObjectives) ? input.specificObjectives : [])
    .map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : '')).filter(Boolean);
  if (specifics.length > MAX.specifics) return { error: `A phase can have up to ${MAX.specifics} specific objectives.` };
  if (specifics.some((item) => item.length > MAX.specific)) return { error: `Keep each specific objective under ${MAX.specific} characters.` };
  const specialistIds = Array.isArray(input.specialistIds) ? [...new Set(input.specialistIds.map(Number))] : null;
  if (specialistIds?.some((id) => !Number.isInteger(id) || id < 1)) return { error: 'Choose the specialists from the list.' };
  return {
    value: {
      specialistIds, name, status, hours, periodStart: start.value, periodEnd: end.value, year: start.year ?? null,
      mainObjective: mainObjective || null, specificObjectives: specifics.length ? JSON.stringify(specifics) : null,
    },
  };
}
const PHASE_COLUMNS = 'name = ?, status = ?, hours = ?, period_start = ?, period_end = ?, main_objective = ?, specific_objectives = ?';
const phaseValues = (p) => [p.name, p.status, p.hours, p.periodStart, p.periodEnd, p.mainObjective, p.specificObjectives];

// The specialists assigned to the phase (null leaves them as they are). Only
// they teach it; none means every specialist may.
async function setPhaseSpecialists(connection, number, specialistIds, adminId) {
  if (specialistIds === null) return { changed: false };
  if (specialistIds.length) {
    const [found] = await connection.query(
      `SELECT id FROM users WHERE id IN (?) AND user_type = 'specialist' AND status = 'active' AND role NOT IN ('admin', 'moderator')`,
      [specialistIds]
    );
    if (found.length !== specialistIds.length) return { refuse: 400, message: 'One of the specialists is no longer active. Reload the page and choose again.' };
  }
  const [current] = await connection.query('SELECT specialist_id FROM phase_specialists WHERE phase_number = ?', [number]);
  const key = (ids) => [...ids].sort((a, b) => a - b).join(',');
  const before = key(current.map((row) => Number(row.specialist_id)));
  await connection.query('DELETE FROM phase_specialists WHERE phase_number = ? AND specialist_id NOT IN (?)', [number, specialistIds.length ? specialistIds : [0]]);
  for (const id of specialistIds) {
    await connection.query('INSERT IGNORE INTO phase_specialists (phase_number, specialist_id, assigned_by) VALUES (?, ?, ?)', [number, id, adminId]);
  }
  return { changed: before !== key(specialistIds), count: specialistIds.length };
}

// ------------------------------------------------------------------ reading

async function getTrainingDesign(req, res) {
  const [phases, goals, questions, assigned] = await Promise.all([loadPhases(), loadGoals(), loadObjectiveQuestions(), loadPhaseSpecialists()]);
  // Every active specialist, for assigning them to phases.
  const [specialistRows] = await pool.query(
    `SELECT id, full_name, email FROM users
     WHERE user_type = 'specialist' AND status = 'active' AND role NOT IN ('admin', 'moderator')
     ORDER BY full_name`
  );
  // The main objectives each module is asked under (from their questions).
  const objectivesOf = (moduleId) => goals.filter((goal) => (questions.get(goal.value) || []).some((question) => question.moduleId === moduleId)).map((goal) => goal.value);
  const [moduleRows] = await pool.query(
    `SELECT lm.id, lm.slug, lm.title, lm.phase, lm.hours, lm.description, lm.competencies, lm.topics, lm.task, lm.task_criteria, lm.uses_computer,
            lm.recommend_as_foundation, lm.learner_note, lm.is_hidden, ${LEARNERS_SQL} AS learners, ${OTHER_USE_SQL} AS other_use
     FROM learning_modules lm
     WHERE ${DESIGN_MODULE}
     ORDER BY lm.sort_order, lm.id`
  );
  const [needRows] = await pool.query('SELECT module_id, prerequisite_id FROM module_prerequisites');
  const modules = moduleRows.map((row) => ({
    id: Number(row.id),
    slug: row.slug,
    title: row.title,
    phase: phaseNumber(row.phase),
    hours: Number(row.hours),
    description: row.description || '',
    competencies: parseGoals(row.competencies),
    topics: parseGoals(row.topics),
    task: row.task || '',
    taskCriteria: parseCriteria(row.task_criteria),
    goals: objectivesOf(Number(row.id)),
    needs: needRows.filter((need) => Number(need.module_id) === Number(row.id)).map((need) => Number(need.prerequisite_id)),
    usesComputer: Boolean(row.uses_computer),
    foundation: Boolean(row.recommend_as_foundation),
    note: row.learner_note || '',
    hidden: Boolean(row.is_hidden),
    learners: Number(row.learners),
    inUse: Number(row.learners) > 0 || Number(row.other_use) > 0,
  }));
  res.json({
    success: true,
    data: {
      // Each main objective with its pre-assessment questions ({ id, moduleId, prompt }).
      goals: goals.map((goal) => ({ ...goal, questions: questions.get(goal.value) || [] })),
      phases: phases.map((phase) => ({
        ...phase,
        specialistIds: assigned.get(phase.number) || [],
        modules: modules.filter((module) => module.phase === phase.number),
      })),
      specialists: specialistRows.map((row) => ({ id: Number(row.id), name: row.full_name, email: row.email })),
    },
  });
}

// ------------------------------------------------------------------ phases

async function phaseCategory(connection, number, name) {
  const slug = `elevate-phase-${number}-topics`;
  const [[category]] = await connection.query('SELECT id FROM skill_categories WHERE slug = ?', [slug]);
  if (category) {
    await connection.query('UPDATE skill_categories SET name = ? WHERE id = ?', [`ELEVATE Phase ${number}: ${name}`, category.id]);
    return Number(category.id);
  }
  const [insert] = await connection.query('INSERT INTO skill_categories (name, slug) VALUES (?, ?)', [`ELEVATE Phase ${number}: ${name}`, slug]);
  return insert.insertId;
}

// A new phase gets the next number (Phase 5 after Phase 4).
async function addPhase(req, res) {
  const input = readPhase(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const phase = input.value;
  const { name } = phase;
  const result = await withTransaction(async (connection) => {
    const [[row]] = await connection.query('SELECT COALESCE(MAX(number), 0) AS last FROM program_phases FOR UPDATE');
    const number = Number(row.last) + 1;
    if (number > 99) return { refuse: 400, message: 'The training design can have up to 99 phases.' };
    await connection.query(
      `INSERT INTO program_phases SET number = ?, year = ?, created_by = ?, ${PHASE_COLUMNS}`,
      [number, phase.year, req.user.id, ...phaseValues(phase)]
    );
    await phaseCategory(connection, number, name);
    const specialists = await setPhaseSpecialists(connection, number, phase.specialistIds || [], req.user.id);
    if (specialists.refuse) return specialists;
    return { number };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', details: `Added Phase ${result.number} · ${name}` });
  res.status(201).json({ success: true, message: `Phase ${result.number} · ${name} added. Add its modules next.`, data: { number: result.number } });
}

async function updatePhase(req, res) {
  const number = Number(req.params.number);
  const input = readPhase(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const phase = input.value;
  const { name } = phase;
  const result = await withTransaction(async (connection) => {
    const [[current]] = await connection.query('SELECT status FROM program_phases WHERE number = ? FOR UPDATE', [number]);
    if (!current) return { refuse: 404, message: 'That phase was not found.' };
    // The year follows the inclusive period; a phase without one keeps the year it had.
    await connection.query(
      `UPDATE program_phases SET year = COALESCE(?, year), ${PHASE_COLUMNS} WHERE number = ?`,
      [phase.year, ...phaseValues(phase), number]
    );
    await phaseCategory(connection, number, name);
    const specialists = await setPhaseSpecialists(connection, number, phase.specialistIds, req.user.id);
    if (specialists.refuse) return specialists;
    return { statusChanged: current.status !== phase.status, specialistsChanged: specialists.changed, specialistCount: specialists.count };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({
    userId: req.user.id,
    action: 'training_design',
    details: `Edited Phase ${number} · ${name}${result.statusChanged ? ` (now ${phase.status})` : ''}${result.specialistsChanged ? ` · ${result.specialistCount ? plural(result.specialistCount, 'specialist', 'specialists') : 'open to every specialist'}` : ''}`,
  });
  // Ongoing or completed, and who teaches it, change what's offered and who's matched.
  if (result.statusChanged || result.specialistsChanged) rematchEveryone();
  res.json({
    success: true,
    message: result.statusChanged
      ? (phase.status === 'completed'
        ? `Phase ${number} is completed: beneficiaries and specialists no longer see it. People learning its modules keep their progress.`
        : `Phase ${number} is ongoing again: beneficiaries and specialists see it.`)
      : `Phase ${number} saved.`,
  });
}

// Only an empty phase can be deleted.
async function deletePhase(req, res) {
  const number = Number(req.params.number);
  const result = await withTransaction(async (connection) => {
    const [[phase]] = await connection.query('SELECT name FROM program_phases WHERE number = ? FOR UPDATE', [number]);
    if (!phase) return { refuse: 404, message: 'That phase was not found.' };
    const [[used]] = await connection.query(`SELECT COUNT(*) AS n FROM learning_modules lm WHERE ${DESIGN_MODULE} AND lm.phase = ?`, [phaseLabel(number)]);
    if (Number(used.n)) return { refuse: 409, message: `Phase ${number} still has modules. Move or delete them first.` };
    const [[goal]] = await connection.query('SELECT label FROM program_goals WHERE start_phase = ?', [number]);
    if (goal) return { refuse: 409, message: `“${goal.label}” starts from Phase ${number}. Choose another phase for it in Main goals first.` };
    await connection.query('DELETE FROM program_phases WHERE number = ?', [number]);
    await connection.query(
      `DELETE sc FROM skill_categories sc WHERE sc.slug = ? AND NOT EXISTS (SELECT 1 FROM skills s WHERE s.category_id = sc.id)`,
      [`elevate-phase-${number}-topics`]
    );
    return { name: phase.name };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', details: `Deleted Phase ${number} · ${result.name}` });
  res.json({ success: true, message: `Phase ${number} deleted.` });
}

// ----------------------------------------------------------------- modules

async function readModule(connection, body, moduleId = null) {
  const input = body || {};
  const title = typeof input.title === 'string' ? input.title.trim().replace(/\s+/g, ' ') : '';
  if (title.length < 3 || title.length > MAX.title) return { error: `Give the module a title (3 to ${MAX.title} characters).` };
  const phase = Number(input.phase);
  const [[phaseRow]] = await connection.query('SELECT name FROM program_phases WHERE number = ?', [phase]);
  if (!phaseRow) return { error: 'Choose the phase.' };
  const hours = Number(input.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 200) return { error: 'Hours must be a whole number from 1 to 200.' };
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (description.length > MAX.description) return { error: `Keep the description under ${MAX.description} characters.` };
  // The module's own task: asked under "Not sure yet", and the first wording
  // offered when the admin adds a question for this module under an objective.
  const task = typeof input.task === 'string' ? input.task.trim().replace(/\s+/g, ' ') : '';
  if (task.length < 5 || task.length > MAX.task) return { error: 'Write the module’s pre-assessment task (one plain sentence).' };
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > MAX.note) return { error: `Keep the note under ${MAX.note} characters.` };
  const taskCriteria = readCriteria(input.taskCriteria, 'The module task');
  if (taskCriteria.error) return taskCriteria;
  const competencies = readList(input.competencies, 'competencies');
  if (competencies.error) return competencies;
  const topics = readList(input.topics, 'topics');
  if (topics.error) return topics;

  // Prerequisites: other modules of the training design, without going in a circle.
  const needs = Array.isArray(input.needs) ? [...new Set(input.needs.map(Number))] : [];
  if (needs.some((id) => !Number.isInteger(id) || id === Number(moduleId))) return { error: 'A module can’t need itself.' };
  if (needs.length) {
    const [found] = await connection.query(`SELECT lm.id FROM learning_modules lm WHERE ${DESIGN_MODULE} AND lm.id IN (?)`, [needs]);
    if (found.length !== needs.length) return { error: 'Choose prerequisites from the training design’s modules.' };
    if (moduleId) {
      const [edges] = await connection.query('SELECT module_id, prerequisite_id FROM module_prerequisites');
      const requires = new Map();
      edges.filter((edge) => Number(edge.module_id) !== Number(moduleId))
        .forEach((edge) => requires.set(Number(edge.module_id), [...(requires.get(Number(edge.module_id)) || []), Number(edge.prerequisite_id)]));
      const reaches = (from, seen = new Set()) => {
        if (from === Number(moduleId)) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        return (requires.get(from) || []).some((next) => reaches(next, seen));
      };
      if (needs.some((id) => reaches(id))) return { error: 'Those prerequisites would go in a circle: one of them already needs this module.' };
    }
  }
  return {
    value: {
      title, phase, phaseName: phaseRow.name, hours, description, task, needs, note: note || null,
      competencies: competencies.value, topics: topics.value, taskCriteria: taskCriteria.value,
      usesComputer: Boolean(input.usesComputer), foundation: Boolean(input.foundation),
    },
  };
}

async function uniqueSlug(connection, title) {
  const base = `elevate-${slugify(title)}`;
  for (let n = 1; n < 100; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const [[moduleTaken]] = await connection.query('SELECT 1 AS taken FROM learning_modules WHERE slug = ?', [slug]);
    const [[skillTaken]] = await connection.query('SELECT 1 AS taken FROM skills WHERE slug = ?', [slug]);
    if (!moduleTaken && !skillTaken) return slug;
  }
  throw new Error('Could not find a free slug for the module.');
}

// The next place at the end of a phase (Phase 2 -> 201, 202, …).
async function endOfPhase(connection, phase) {
  const [[row]] = await connection.query(
    `SELECT COALESCE(MAX(lm.sort_order), ?) AS last FROM learning_modules lm
     WHERE ${DESIGN_MODULE} AND lm.phase = ? AND lm.sort_order BETWEEN ? AND ?`,
    [phase * 100, phaseLabel(phase), phase * 100, phase * 100 + 99]
  );
  return Number(row.last) + 1;
}

async function setPrerequisites(connection, moduleId, needs) {
  await connection.query('DELETE FROM module_prerequisites WHERE module_id = ?', [moduleId]);
  for (const prerequisiteId of needs) {
    await connection.query('INSERT INTO module_prerequisites (module_id, prerequisite_id) VALUES (?, ?)', [moduleId, prerequisiteId]);
  }
}

async function addModule(req, res) {
  const result = await withTransaction(async (connection) => {
    const input = await readModule(connection, req.body);
    if (input.error) return { refuse: 400, message: input.error };
    const m = input.value;
    const slug = await uniqueSlug(connection, m.title);
    const categoryId = await phaseCategory(connection, m.phase, m.phaseName);
    const [skill] = await connection.query('INSERT INTO skills (category_id, name, slug, is_approved) VALUES (?, ?, ?, 1)', [categoryId, m.title.slice(0, 150), slug]);
    const [module] = await connection.query(
      `INSERT INTO learning_modules (slug, phase, title, description, competencies, topics, task, task_criteria, uses_computer, recommend_as_foundation,
         learner_note, hours, sort_order, approval_status, is_elevate_program)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 1)`,
      [slug, phaseLabel(m.phase), m.title, m.description, m.competencies, m.topics, m.task, m.taskCriteria, m.usesComputer ? 1 : 0,
        m.foundation ? 1 : 0, m.note, m.hours, await endOfPhase(connection, m.phase)]
    );
    await connection.query('INSERT INTO module_skills (module_id, skill_id, is_primary) VALUES (?, ?, 1)', [module.insertId, skill.insertId]);
    await setPrerequisites(connection, module.insertId, m.needs);
    return { id: module.insertId, title: m.title, phase: m.phase };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', moduleId: result.id, details: `Added “${result.title}” to Phase ${result.phase}` });
  res.status(201).json({ success: true, message: `“${result.title}” added to Phase ${result.phase}. Specialists can now pick it and make their module for it.`, data: { id: result.id } });
}

async function updateModule(req, res) {
  const moduleId = Number(req.params.moduleId);
  const result = await withTransaction(async (connection) => {
    const [[current]] = await connection.query(`SELECT lm.phase FROM learning_modules lm WHERE lm.id = ? AND ${DESIGN_MODULE} FOR UPDATE`, [moduleId]);
    if (!current) return { refuse: 404, message: 'That module was not found.' };
    const input = await readModule(connection, req.body, moduleId);
    if (input.error) return { refuse: 400, message: input.error };
    const m = input.value;
    const moved = phaseNumber(current.phase) !== m.phase;
    await connection.query(
      `UPDATE learning_modules SET title = ?, phase = ?, description = ?, competencies = ?, topics = ?, task = ?, task_criteria = ?, uses_computer = ?,
         recommend_as_foundation = ?, learner_note = ?, hours = ?${moved ? ', sort_order = ?' : ''} WHERE id = ?`,
      [m.title, phaseLabel(m.phase), m.description, m.competencies, m.topics, m.task, m.taskCriteria, m.usesComputer ? 1 : 0,
        m.foundation ? 1 : 0, m.note, m.hours, ...(moved ? [await endOfPhase(connection, m.phase)] : []), moduleId]
    );
    // The skill behind it keeps the same name and phase (its slug stays, so links don't break).
    const categoryId = await phaseCategory(connection, m.phase, m.phaseName);
    await connection.query(
      'UPDATE skills s JOIN module_skills ms ON ms.skill_id = s.id AND ms.module_id = ? AND ms.is_primary = 1 SET s.name = ?, s.category_id = ?',
      [moduleId, m.title.slice(0, 150), categoryId]
    );
    await setPrerequisites(connection, moduleId, m.needs);
    return { title: m.title };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', moduleId, details: `Edited “${result.title}”` });
  res.json({ success: true, message: `“${result.title}” saved.` });
}

// Swap a module with its neighbour in the same phase (direction -1 up, 1 down).
async function moveModule(req, res) {
  const moduleId = Number(req.params.moduleId);
  const direction = Number(req.body?.direction) < 0 ? -1 : 1;
  const result = await withTransaction(async (connection) => {
    const [[me]] = await connection.query(`SELECT lm.phase FROM learning_modules lm WHERE lm.id = ? AND ${DESIGN_MODULE}`, [moduleId]);
    if (!me) return { refuse: 404, message: 'That module was not found.' };
    const [rows] = await connection.query(
      `SELECT lm.id FROM learning_modules lm WHERE ${DESIGN_MODULE} AND lm.phase = ? ORDER BY lm.sort_order, lm.id FOR UPDATE`,
      [me.phase]
    );
    const order = rows.map((row) => Number(row.id));
    const i = order.indexOf(moduleId);
    if (order[i + direction] === undefined) return { moved: false };
    [order[i], order[i + direction]] = [order[i + direction], order[i]];
    // Renumber the phase so every place is distinct (Phase 2 -> 201, 202, …).
    const base = (phaseNumber(me.phase) || 99) * 100;
    for (const [index, id] of order.entries()) {
      await connection.query('UPDATE learning_modules SET sort_order = ? WHERE id = ?', [base + index + 1, id]);
    }
    return { moved: true };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  res.json({ success: true, data: result });
}

// Hide a module (people learning it keep their progress), or show it again.
async function setModuleHidden(req, res) {
  const moduleId = Number(req.params.moduleId);
  const hidden = Boolean(req.body?.hidden);
  const [[module]] = await pool.query(`SELECT lm.title FROM learning_modules lm WHERE lm.id = ? AND ${DESIGN_MODULE}`, [moduleId]);
  if (!module) return res.status(404).json({ success: false, message: 'That module was not found.' });
  await pool.query('UPDATE learning_modules SET is_hidden = ? WHERE id = ?', [hidden ? 1 : 0, moduleId]);
  await logActivity({ userId: req.user.id, action: 'training_design', moduleId, details: `${hidden ? 'Hid' : 'Showed'} “${module.title}”` });
  rematchEveryone();
  res.json({ success: true, message: hidden ? `“${module.title}” is hidden. People learning it keep their progress.` : `“${module.title}” is shown again.` });
}

// Delete a module no one has used. One that people are learning, or that a
// specialist made a module for, can only be hidden.
async function removeModule(req, res) {
  const moduleId = Number(req.params.moduleId);
  const result = await withTransaction(async (connection) => {
    const [[module]] = await connection.query(
      `SELECT lm.title, ${LEARNERS_SQL} AS learners, ${OTHER_USE_SQL} AS other_use
       FROM learning_modules lm WHERE lm.id = ? AND ${DESIGN_MODULE} FOR UPDATE`,
      [moduleId]
    );
    if (!module) return { refuse: 404, message: 'That module was not found.' };
    if (Number(module.learners) || Number(module.other_use)) {
      return { refuse: 409, message: `“${module.title}” is in use (beneficiaries, a specialist’s work or past pre-assessments), so it can’t be deleted. Hide it instead.` };
    }
    const [skills] = await connection.query('SELECT skill_id FROM module_skills WHERE module_id = ?', [moduleId]);
    await connection.query('DELETE FROM learning_modules WHERE id = ?', [moduleId]);
    // Its skill too, unless another module still uses it.
    for (const { skill_id: skillId } of skills) {
      const [[used]] = await connection.query('SELECT COUNT(*) AS n FROM module_skills WHERE skill_id = ?', [skillId]);
      if (!Number(used.n)) await connection.query('DELETE FROM skills WHERE id = ?', [skillId]);
    }
    return { title: module.title };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', details: `Deleted “${result.title}”` });
  rematchEveryone();
  res.json({ success: true, message: `“${result.title}” deleted.` });
}

// ------------------------------------------------------------- main objectives
// (program_goals: "goals" in the code and database, "main objectives" on screen)

// The answers to "What is your main objective in joining ELEVATE?", saved
// together: renamed, added and removed. "Not sure yet" (starts from Phase 1)
// always stays. An objective can be removed only while no beneficiary chose
// it; its questions go with it.
async function saveGoals(req, res) {
  const input = req.body?.goals;
  if (!Array.isArray(input) || input.length > MAX.goals + 1) {
    return res.status(400).json({ success: false, message: `Keep up to ${MAX.goals} main objectives besides “Not sure yet”.` });
  }
  const goals = input.map((goal) => ({
    value: typeof goal?.value === 'string' ? goal.value : null,
    label: typeof goal?.label === 'string' ? goal.label.trim().replace(/\s+/g, ' ') : '',
    startPhase: goal?.startPhase,
  }));
  if (goals.some((goal) => goal.label.length < 3 || goal.label.length > MAX.goal)) {
    return res.status(400).json({ success: false, message: `Write each main objective in 3 to ${MAX.goal} characters.` });
  }
  if (new Set(goals.map((goal) => goal.label.toLowerCase())).size !== goals.length) {
    return res.status(400).json({ success: false, message: 'Each main objective must be different.' });
  }
  const result = await withTransaction(async (connection) => {
    const [existing] = await connection.query('SELECT value, label, start_phase FROM program_goals FOR UPDATE');
    const byValue = new Map(existing.map((row) => [row.value, row]));
    if (goals.some((goal) => goal.value && !byValue.has(goal.value))) {
      return { refuse: 409, message: 'The main objectives were changed meanwhile. Reload the page and try again.' };
    }
    const kept = new Set(goals.map((goal) => goal.value).filter(Boolean));
    const undecided = existing.find((row) => row.start_phase !== null);
    if (undecided && !kept.has(undecided.value)) return { refuse: 400, message: `“${undecided.label}” can’t be removed: it’s for beneficiaries who don’t have a main objective yet.` };
    if (!goals.some((goal) => !goal.value || byValue.get(goal.value).start_phase === null)) {
      return { refuse: 400, message: `Keep at least one main objective besides “${undecided?.label || 'Not sure yet'}”.` };
    }
    // "Not sure yet": the phase it starts from (locked so it can't be deleted meanwhile), or 0 = all phases.
    const startPhase = undecided && goals.find((goal) => goal.value === undecided.value).startPhase;
    if (undecided && startPhase !== 0) {
      const [[phase]] = Number.isInteger(startPhase) ? await connection.query('SELECT number FROM program_phases WHERE number = ? FOR UPDATE', [startPhase]) : [[]];
      if (!phase) return { refuse: 400, message: `Choose the phase “${undecided.label}” starts from.` };
    }
    for (const row of existing.filter((goal) => !kept.has(goal.value))) {
      const [[use]] = await connection.query('SELECT COUNT(*) AS people FROM elevate_learner_profiles WHERE goal_track = ?', [row.value]);
      if (Number(use.people)) {
        return { refuse: 409, message: `“${row.label}” can’t be removed: ${plural(use.people, 'beneficiary', 'beneficiaries')} chose it. You can rename it instead.` };
      }
      // Its questions (objective_questions) are removed with it.
      await connection.query('DELETE FROM program_goals WHERE value = ?', [row.value]);
    }
    for (const goal of goals) {
      if (goal.value) {
        const start = byValue.get(goal.value).start_phase === null ? null : startPhase;
        await connection.query('UPDATE program_goals SET label = ?, start_phase = ? WHERE value = ?', [goal.label, start, goal.value]);
      } else {
        // A short value that never changes (modules and answers keep it); the label can.
        const base = slugify(goal.label).slice(0, 24).replace(/-+$/, '') || 'goal';
        let value = base;
        for (let n = 2; byValue.has(value); n += 1) value = `${base}-${n}`;
        byValue.set(value, { value });
        // Before "Not sure yet", which is ordered last anyway.
        await connection.query('INSERT INTO program_goals (value, label) VALUES (?, ?)', [value, goal.label]);
      }
    }
    return { ok: true };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', details: 'Edited the main objectives of the pre-assessment' });
  res.json({ success: true, message: 'Main objectives saved. Add each new one’s questions with its Questions button.' });
}

// The pre-assessment questions under one main objective, saved together in
// order: [{ moduleId, prompt }]. Each checks a module of the training design;
// several can check the same module (their ratings are averaged).
// "Not sure yet" has no list: it asks each module's own task for its phase.
const MAX_QUESTIONS = 40;
async function saveObjectiveQuestions(req, res) {
  const value = String(req.params.value || '');
  const input = req.body?.questions;
  if (!Array.isArray(input)) return res.status(400).json({ success: false, message: 'Send the list of questions.' });
  if (input.length > MAX_QUESTIONS) return res.status(400).json({ success: false, message: `A main objective can have up to ${MAX_QUESTIONS} questions.` });
  const questions = input.map((item, index) => ({
    moduleId: Number(item?.moduleId),
    prompt: typeof item?.prompt === 'string' ? item.prompt.trim().replace(/\s+/g, ' ') : '',
    criteria: readCriteria(item?.criteria, `Question ${index + 1}`),
    // How much it counts toward its module's score: 1 (normal) to 5.
    weight: item?.weight === undefined || item?.weight === null ? 1 : Number(item.weight),
  }));
  const badWeight = questions.findIndex((item) => !Number.isInteger(item.weight) || item.weight < 1 || item.weight > 5);
  if (badWeight !== -1) return res.status(400).json({ success: false, message: `Question ${badWeight + 1}: the weight must be 1 to 5.` });
  const badCriteria = questions.find((item) => item.criteria.error);
  if (badCriteria) return res.status(400).json({ success: false, message: badCriteria.criteria.error });
  const badPrompt = questions.findIndex((item) => item.prompt.length < 5 || item.prompt.length > MAX.task);
  if (badPrompt !== -1) return res.status(400).json({ success: false, message: `Question ${badPrompt + 1}: write one plain sentence (5 to ${MAX.task} characters).` });
  const noModule = questions.findIndex((item) => !Number.isInteger(item.moduleId) || item.moduleId < 1);
  if (noModule !== -1) return res.status(400).json({ success: false, message: `Question ${noModule + 1}: choose the module it checks.` });
  if (new Set(questions.map((item) => item.prompt.toLowerCase())).size !== questions.length) {
    return res.status(400).json({ success: false, message: 'Two of the questions are the same. Make each one different.' });
  }
  const result = await withTransaction(async (connection) => {
    const [[goal]] = await connection.query('SELECT value, label, start_phase FROM program_goals WHERE value = ? FOR UPDATE', [value]);
    if (!goal) return { refuse: 404, message: 'That main objective was not found. Reload the page.' };
    if (goal.start_phase !== null) return { refuse: 400, message: `“${goal.label}” asks each module of its phase, so it has no question list.` };
    const moduleIds = [...new Set(questions.map((item) => item.moduleId))];
    if (moduleIds.length) {
      // A hidden module's questions can stay; they're just not asked while it's hidden.
      const [found] = await connection.query(`SELECT lm.id FROM learning_modules lm WHERE ${DESIGN_MODULE} AND lm.id IN (?)`, [moduleIds]);
      if (found.length !== moduleIds.length) return { refuse: 400, message: 'Choose each question’s module from the modules of the training design.' };
    }
    await connection.query('DELETE FROM objective_questions WHERE goal_value = ?', [value]);
    for (const [index, item] of questions.entries()) {
      await connection.query(
        'INSERT INTO objective_questions (goal_value, module_id, prompt, criteria, weight, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        [value, item.moduleId, item.prompt, item.criteria.value, item.weight, index + 1]
      );
    }
    return { label: goal.label };
  });
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'training_design', details: `Edited the questions of “${result.label}” (${plural(questions.length, 'question', 'questions')})` });
  res.json({
    success: true,
    message: questions.length
      ? `Questions for “${result.label}” saved. The next beneficiaries who choose it are asked these.`
      : `“${result.label}” has no questions now, so it isn’t offered in the pre-assessment until you add some.`,
  });
}

module.exports = { saveGoals, saveObjectiveQuestions, getTrainingDesign, addPhase, updatePhase, deletePhase, addModule, updateModule, moveModule, setModuleHidden, removeModule };
