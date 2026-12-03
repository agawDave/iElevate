// The ELEVATE training design by phase (table program_phases). Each phase has a
// number, a name and the year it was created, and holds the modules made for
// it (learning_modules.phase = "ELEVATE Phase N"). Every visible module of
// every ongoing phase is offered: the pre-assessment asks about it, beneficiaries
// are matched for it and specialists can pick it. The admin hides a module to
// retire it, or marks a whole phase completed.
const { pool } = require('../config/db');

const phaseLabel = (number) => `ELEVATE Phase ${number}`;
const phaseNumber = (phase) => Number(String(phase || '').match(/\d+/)?.[0]) || null;

// SQL condition: the learning_modules row `alias` is offered: not hidden, and
// its phase is ongoing (a completed phase's modules are no longer offered).
function offeredSql(alias) {
  return `(${alias}.is_hidden = 0 AND NOT EXISTS (SELECT 1 FROM program_phases done_phase
    WHERE done_phase.status = 'completed' AND ${alias}.phase = CONCAT('ELEVATE Phase ', done_phase.number)))`;
}

// Offered, or still in use (someone applied, is learning or finished it), so
// lists and reports keep topics people are part of.
function offeredOrInUseSql(alias) {
  return `(${offeredSql(alias)} OR EXISTS (SELECT 1 FROM elevate_module_assignments in_use WHERE in_use.module_id = ${alias}.id))`;
}

// SQL condition: the specialist may teach the learning_modules row `alias`. A
// phase the admin assigned specialists to (phase_specialists) is taught only by
// them; a phase without any is open to every specialist. `specialist` is the
// specialist's id (a number) or an SQL column such as 'u.id'.
function phaseAllowsSql(alias, specialist) {
  const who = typeof specialist === 'number' ? String(Math.trunc(specialist)) : specialist;
  return `(NOT EXISTS (SELECT 1 FROM phase_specialists any_ps WHERE ${alias}.phase = CONCAT('ELEVATE Phase ', any_ps.phase_number))
    OR EXISTS (SELECT 1 FROM phase_specialists my_ps WHERE ${alias}.phase = CONCAT('ELEVATE Phase ', my_ps.phase_number) AND my_ps.specialist_id = ${who}))`;
}

// The specialists assigned to each phase: Map phase number -> [specialist id].
async function loadPhaseSpecialists(connection = pool) {
  const [rows] = await connection.query('SELECT phase_number, specialist_id FROM phase_specialists ORDER BY phase_number, specialist_id');
  const byPhase = new Map();
  rows.forEach((row) => byPhase.set(Number(row.phase_number), [...(byPhase.get(Number(row.phase_number)) || []), Number(row.specialist_id)]));
  return byPhase;
}

// What each answer to a pre-assessment question means, [never, with help, on
// my own] (a blank one means no description), or null when none is written.
function parseCriteria(value) {
  try {
    const parsed = JSON.parse(value || 'null');
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const items = parsed.map((item) => (typeof item === 'string' ? item : ''));
    return items.some(Boolean) ? items : null;
  } catch {
    return null;
  }
}

function parseGoals(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((goal) => typeof goal === 'string') : [];
  } catch {
    return [];
  }
}

// Every phase with its details: status (ongoing or completed; only ongoing
// phases are offered), planned hours, inclusive period ('YYYY-MM' months),
// main objective and specific objectives. { ongoingOnly } leaves out completed phases.
async function loadPhases(connection = pool, { ongoingOnly = false } = {}) {
  const [rows] = await connection.query(
    `SELECT number, name, year, status, hours, period_start, period_end, main_objective, specific_objectives
     FROM program_phases ${ongoingOnly ? "WHERE status = 'ongoing'" : ''} ORDER BY number`
  );
  return rows.map((row) => ({
    number: Number(row.number),
    name: row.name,
    year: row.year === null ? null : Number(row.year),
    status: row.status,
    hours: row.hours === null ? null : Number(row.hours),
    periodStart: row.period_start ? String(row.period_start).slice(0, 7) : null,
    periodEnd: row.period_end ? String(row.period_end).slice(0, 7) : null,
    mainObjective: row.main_objective || '',
    specificObjectives: parseGoals(row.specific_objectives),
  }));
}

// The answers to "What is your main goal in joining ELEVATE?", which the admin
// manages (table program_goals). Modules list the goals that need them; the
// "Not sure yet" answer always comes last and has a startPhase the admin picks
// (a phase number, or 0 = all phases). Normal goals have startPhase null.
async function loadGoals(connection = pool) {
  const [rows] = await connection.query('SELECT value, label, start_phase FROM program_goals ORDER BY start_phase IS NOT NULL, id');
  return rows.map((row) => ({ value: row.value, label: row.label, startPhase: row.start_phase === null ? null : Number(row.start_phase) }));
}

// The offered modules as the pre-assessment uses them, in the training design's order:
// { code, moduleId, slug, title, phase, skillId, task, goals, needs, computerBased, foundation, note }.
async function loadProgramTopics(connection = pool) {
  const [rows] = await connection.query(
    `SELECT lm.id, lm.slug, lm.title, lm.phase, lm.task, lm.task_criteria, lm.goal_tracks, lm.uses_computer,
            lm.recommend_as_foundation, lm.learner_note, s.id AS skill_id
     FROM learning_modules lm
     JOIN module_skills ms ON ms.module_id = lm.id AND ms.is_primary = 1
     JOIN skills s ON s.id = ms.skill_id AND s.is_approved = 1
     WHERE lm.is_elevate_program = 1 AND lm.approval_status = 'approved' AND ${offeredSql('lm')}
       AND lm.task IS NOT NULL AND lm.task <> ''
     ORDER BY lm.sort_order, lm.id`
  );
  const ids = rows.map((row) => row.id);
  const [needRows] = ids.length
    ? await connection.query('SELECT module_id, prerequisite_id FROM module_prerequisites WHERE module_id IN (?)', [ids])
    : [[]];
  const slugById = new Map(rows.map((row) => [Number(row.id), row.slug]));
  return rows.map((row, index) => ({
    code: `T${index + 1}`,
    moduleId: Number(row.id),
    slug: row.slug,
    title: row.title,
    phase: row.phase,
    skillId: Number(row.skill_id),
    task: row.task,
    taskCriteria: parseCriteria(row.task_criteria),
    goals: parseGoals(row.goal_tracks),
    // Prerequisites that are hidden don't hold anything back.
    needs: needRows.filter((need) => Number(need.module_id) === Number(row.id))
      .map((need) => slugById.get(Number(need.prerequisite_id))).filter(Boolean),
    computerBased: Boolean(row.uses_computer),
    foundation: Boolean(row.recommend_as_foundation),
    note: row.learner_note || null,
  }));
}

// The pre-assessment questions under each main objective, in the admin's order:
// Map objective value -> [{ id, moduleId, prompt, criteria, weight }]. Each checks
// one module; weight (1 to 5) is how much its answer counts toward that module's score.
async function loadObjectiveQuestions(connection = pool) {
  const [rows] = await connection.query('SELECT id, goal_value, module_id, prompt, criteria, weight FROM objective_questions ORDER BY goal_value, sort_order, id');
  const byGoal = new Map();
  rows.forEach((row) => {
    if (!byGoal.has(row.goal_value)) byGoal.set(row.goal_value, []);
    byGoal.get(row.goal_value).push({ id: Number(row.id), moduleId: Number(row.module_id), prompt: row.prompt, criteria: parseCriteria(row.criteria), weight: Number(row.weight) || 1 });
  });
  return byGoal;
}

// Every module's prerequisites by slug, for starting next-up topics.
async function loadPrerequisiteSlugs(connection = pool) {
  const [rows] = await connection.query(
    `SELECT m.slug AS module_slug, p.slug AS prerequisite_slug
     FROM module_prerequisites mp
     JOIN learning_modules m ON m.id = mp.module_id
     JOIN learning_modules p ON p.id = mp.prerequisite_id`
  );
  const bySlug = new Map();
  rows.forEach((row) => bySlug.set(row.module_slug, [...(bySlug.get(row.module_slug) || []), row.prerequisite_slug]));
  return bySlug;
}

module.exports = { phaseLabel, phaseNumber, offeredSql, offeredOrInUseSql, phaseAllowsSql, loadPhaseSpecialists, parseGoals, parseCriteria, loadPhases, loadGoals, loadProgramTopics, loadObjectiveQuestions, loadPrerequisiteSlugs };
