const { pool } = require('../config/db');

// A beneficiary's own skills on their skill profile (My Learning Plan): skills
// from work, school or life, outside ELEVATE, each with a level. They show on
// the learning plan and portfolio, to their specialist and the admin, and don't
// change which modules they get (the pre-assessment decides that).
const LEVELS = ['beginner', 'good', 'very_good'];
const MAX_SKILLS = 30;
const MAX_NAME = 100;

const dto = (row) => ({ id: Number(row.id), name: row.name, level: row.level });

// Anyone's list, for the views that show it (portfolio, specialist, admin).
async function loadOwnSkills(userId, connection = pool) {
  const [rows] = await connection.query('SELECT id, name, level FROM beneficiary_skills WHERE user_id = ? ORDER BY created_at, id', [userId]);
  return rows.map(dto);
}

async function isBeneficiary(userId) {
  const [[user]] = await pool.query("SELECT user_type FROM users WHERE id = ? AND status = 'active'", [userId]);
  return user?.user_type === 'beneficiary';
}

function readSkill(body = {}) {
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > MAX_NAME) return { error: `Write the skill in 2 to ${MAX_NAME} characters, e.g. “Typing” or “Canva”.` };
  const level = LEVELS.includes(body.level) ? body.level : null;
  if (!level) return { error: 'Choose how good you are: Beginner, Good or Very good.' };
  return { value: { name, level } };
}

async function sameNameTaken(userId, name, exceptId = 0) {
  const [rows] = await pool.query('SELECT id FROM beneficiary_skills WHERE user_id = ? AND LOWER(name) = LOWER(?) AND id <> ?', [userId, name, exceptId]);
  return rows.length > 0;
}

async function listMyOwnSkills(req, res) {
  if (!await isBeneficiary(req.user.id)) return res.status(403).json({ success: false, message: 'Only beneficiaries have a skill profile.' });
  res.json({ success: true, data: await loadOwnSkills(req.user.id) });
}

async function addOwnSkill(req, res) {
  if (!await isBeneficiary(req.user.id)) return res.status(403).json({ success: false, message: 'Only beneficiaries have a skill profile.' });
  const input = readSkill(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM beneficiary_skills WHERE user_id = ?', [req.user.id]);
  if (Number(n) >= MAX_SKILLS) return res.status(400).json({ success: false, message: `You can list up to ${MAX_SKILLS} skills.` });
  if (await sameNameTaken(req.user.id, input.value.name)) return res.status(409).json({ success: false, message: `“${input.value.name}” is already in your skill profile.` });
  const [result] = await pool.query('INSERT INTO beneficiary_skills (user_id, name, level) VALUES (?, ?, ?)', [req.user.id, input.value.name, input.value.level]);
  res.status(201).json({ success: true, message: `“${input.value.name}” added to your skill profile.`, data: { id: result.insertId } });
}

async function updateOwnSkill(req, res) {
  const input = readSkill(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const id = Number(req.params.skillId);
  if (await sameNameTaken(req.user.id, input.value.name, id)) return res.status(409).json({ success: false, message: `“${input.value.name}” is already in your skill profile.` });
  const [result] = await pool.query('UPDATE beneficiary_skills SET name = ?, level = ? WHERE id = ? AND user_id = ?', [input.value.name, input.value.level, id, req.user.id]);
  if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Skill not found.' });
  res.json({ success: true, message: 'Skill saved.' });
}

async function removeOwnSkill(req, res) {
  const [result] = await pool.query('DELETE FROM beneficiary_skills WHERE id = ? AND user_id = ?', [Number(req.params.skillId), req.user.id]);
  if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Skill not found.' });
  res.json({ success: true, message: 'Skill removed.' });
}

module.exports = { LEVELS, loadOwnSkills, listMyOwnSkills, addOwnSkill, updateOwnSkill, removeOwnSkill };
