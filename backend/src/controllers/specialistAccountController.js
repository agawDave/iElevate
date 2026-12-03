const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../config/db');
const { logActivity } = require('../lib/activityLog');
const { recomputeAssignmentsForSpecialist } = require('../services/elevateAssignmentService');

// Specialists join iELEVATE in one of two ways, both started by the admin
// (project leader):
//   - Invite: the admin makes a one-time sign-up link for an email address and
//     sends it themselves (Messenger, SMS, email). Whoever opens it signs up as
//     a specialist with that email and the role on the invite.
//   - Assigned: the admin creates the account directly and passes on the
//     temporary password shown once.
// The admin also edits a specialist's name, email, contact number, gender and role.

const ROLES = ['lead_trainer', 'trainer', 'facilitator', 'resource_speaker'];
const ROLE_LABELS = { lead_trainer: 'Lead Trainer', trainer: 'Trainer', facilitator: 'Facilitator', resource_speaker: 'Resource Speaker' };
const SEXES = ['female', 'male', 'prefer_not_to_say'];
const INVITE_DAYS = 14;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE = /^\+?[0-9][0-9 -]{6,18}$/;

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// A temporary password that is easy to read out (no 0/O, 1/l/I).
function temporaryPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(10);
  return Array.from(bytes, (byte) => letters[byte % letters.length]).join('');
}

// { fullName, email, mobileNumber, sex, role }; `partial` allows a missing name.
function readSpecialist(body, { requireName = true } = {}) {
  const input = body || {};
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim().replace(/\s+/g, ' ') : '';
  if ((requireName || fullName) && (fullName.length < 2 || fullName.length > 150)) return { error: 'Enter the specialist’s complete name.' };
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 190) return { error: 'Enter a valid email address.' };
  const mobile = typeof input.mobileNumber === 'string' ? input.mobileNumber.trim() : '';
  if (mobile && !MOBILE.test(mobile)) return { error: 'Enter a valid contact number, e.g. 0917 123 4567.' };
  const sex = input.sex || null;
  if (sex !== null && !SEXES.includes(sex)) return { error: 'Choose the gender from the list.' };
  if (!ROLES.includes(input.role)) return { error: 'Choose the specialist’s role.' };
  return { value: { fullName, email, mobile: mobile || null, sex, role: input.role } };
}

async function emailTaken(email, exceptId = null) {
  const [[row]] = await pool.query('SELECT id FROM users WHERE (email = ? OR deleted_email = ?) AND id <> ?', [email, email, exceptId || 0]);
  return Boolean(row);
}

// ------------------------------------------------------------------ assigned

// The admin creates a specialist account; the temporary password is shown once.
async function createSpecialist(req, res) {
  const input = readSpecialist(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const s = input.value;
  if (await emailTaken(s.email)) return res.status(409).json({ success: false, message: 'That email address already has an account.' });
  const password = temporaryPassword();
  const [result] = await pool.query(
    `INSERT INTO users (uuid, full_name, email, password_hash, mobile_number, sex, user_type, specialist_role, oauth_provider)
     VALUES (?, ?, ?, ?, ?, ?, 'specialist', ?, 'local')`,
    [uuidv4(), s.fullName, s.email, await bcrypt.hash(password, 12), s.mobile, s.sex, s.role]
  );
  await logActivity({ userId: req.user.id, action: 'specialist_account', targetUserId: result.insertId, details: `Added ${s.fullName} as ${ROLE_LABELS[s.role]}` });
  res.status(201).json({
    success: true,
    message: `${s.fullName} can now log in as a specialist.`,
    data: { id: result.insertId, email: s.email, temporaryPassword: password },
  });
}

// The admin edits a specialist's name, email, contact number, gender and role.
async function updateSpecialist(req, res) {
  const id = Number(req.params.id);
  const input = readSpecialist(req.body);
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const s = input.value;
  const [[user]] = await pool.query("SELECT id, status FROM users WHERE id = ? AND user_type = 'specialist' AND role NOT IN ('admin', 'moderator')", [id]);
  if (!user) return res.status(404).json({ success: false, message: 'Specialist not found.' });
  if (user.status === 'deleted') return res.status(409).json({ success: false, message: 'Restore this account before editing it.' });
  if (await emailTaken(s.email, id)) return res.status(409).json({ success: false, message: 'Another account already uses that email address.' });
  await pool.query(
    'UPDATE users SET full_name = ?, email = ?, mobile_number = ?, sex = ?, specialist_role = ? WHERE id = ?',
    [s.fullName, s.email, s.mobile, s.sex, s.role, id]
  );
  await logActivity({ userId: req.user.id, action: 'specialist_account', targetUserId: id, details: `Edited ${s.fullName} (${ROLE_LABELS[s.role]})` });
  res.json({ success: true, message: `${s.fullName} saved.` });
}

// ------------------------------------------------------------------- invites

function inviteDto(row) {
  return {
    id: Number(row.id),
    email: row.email,
    fullName: row.full_name || '',
    role: row.specialist_role,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    usedBy: row.used_by_name || null,
    expired: !row.used_at && Boolean(row.is_expired),
  };
}

// Open invites first, then the ones used in the last 30 days.
async function listInvites(req, res) {
  const [rows] = await pool.query(
    `SELECT i.id, i.email, i.full_name, i.specialist_role, i.created_at, i.expires_at, i.used_at,
            u.full_name AS used_by_name, i.expires_at < NOW() AS is_expired
     FROM specialist_invites i LEFT JOIN users u ON u.id = i.used_by
     WHERE i.used_at IS NULL OR i.used_at > NOW() - INTERVAL 30 DAY
     ORDER BY i.used_at IS NOT NULL, i.created_at DESC
     LIMIT 100`
  );
  res.json({ success: true, data: rows.map(inviteDto) });
}

// A new invite returns its token once (only its hash is kept); the page builds the link.
async function createInvite(req, res) {
  const input = readSpecialist(req.body, { requireName: false });
  if (input.error) return res.status(400).json({ success: false, message: input.error });
  const s = input.value;
  if (await emailTaken(s.email)) return res.status(409).json({ success: false, message: 'That email address already has an account.' });
  const token = crypto.randomBytes(24).toString('base64url');
  // A new invite for the same email replaces the open one.
  await pool.query('DELETE FROM specialist_invites WHERE email = ? AND used_at IS NULL', [s.email]);
  const [result] = await pool.query(
    `INSERT INTO specialist_invites (token_hash, email, full_name, specialist_role, created_by, expires_at)
     VALUES (?, ?, ?, ?, ?, NOW() + INTERVAL ${INVITE_DAYS} DAY)`,
    [hashToken(token), s.email, s.fullName || null, s.role, req.user.id]
  );
  await logActivity({ userId: req.user.id, action: 'specialist_account', details: `Invited ${s.email} as ${ROLE_LABELS[s.role]}` });
  res.status(201).json({
    success: true,
    message: `Invite made. Copy the link and send it to ${s.fullName || s.email}. It works once, for ${INVITE_DAYS} days.`,
    data: { id: result.insertId, token, days: INVITE_DAYS },
  });
}

async function revokeInvite(req, res) {
  const [result] = await pool.query('DELETE FROM specialist_invites WHERE id = ? AND used_at IS NULL', [Number(req.params.id)]);
  if (!result.affectedRows) return res.status(404).json({ success: false, message: 'That invite was already used or removed.' });
  res.json({ success: true, message: 'Invite cancelled. Its link no longer works.' });
}

// The open, unexpired invite for a token, or null.
async function findInvite(token, connection = pool) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const [[row]] = await connection.query(
    `SELECT id, email, full_name, specialist_role FROM specialist_invites
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()${connection === pool ? '' : ' FOR UPDATE'}`,
    [hashToken(token)]
  );
  return row || null;
}

// Public: what the sign-up page shows for an invite link.
async function getInvite(req, res) {
  const invite = await findInvite(req.params.token);
  if (!invite) return res.status(404).json({ success: false, message: 'This invite link has expired, was already used, or was cancelled. Ask the project leader for a new one.' });
  res.json({ success: true, data: { email: invite.email, fullName: invite.full_name || '', role: invite.specialist_role, roleLabel: ROLE_LABELS[invite.specialist_role] } });
}

// ------------------------------------------------------- switching account type

// The admin makes a beneficiary a specialist (with a role), or a specialist a
// beneficiary again. Not while it would leave someone mid-topic: a beneficiary
// still learning a topic, or a specialist who still has learners, has to finish
// first. Records (certificates, portfolio, past topics) are kept either way.
async function setUserType(req, res) {
  const id = Number(req.params.id);
  const target = req.body?.userType;
  if (!['specialist', 'beneficiary'].includes(target)) return res.status(400).json({ success: false, message: 'Choose specialist or beneficiary.' });
  if (target === 'specialist' && !ROLES.includes(req.body?.role)) return res.status(400).json({ success: false, message: 'Choose the specialist’s role.' });

  const connection = await pool.getConnection();
  let result;
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query(
      "SELECT id, full_name, user_type, status FROM users WHERE id = ? AND role NOT IN ('admin', 'moderator') FOR UPDATE",
      [id]
    );
    if (!user) result = { refuse: 404, message: 'Account not found.' };
    else if (user.status === 'deleted') result = { refuse: 409, message: 'Restore this account first.' };
    else if (user.user_type === target) result = { refuse: 409, message: `${user.full_name} is already a ${target}.` };
    else if (target === 'specialist') {
      // Learning a topic now: accepted by a specialist and not finished.
      const [learning] = await connection.query(
        `SELECT lm.title FROM elevate_module_assignments a JOIN learning_modules lm ON lm.id = a.module_id
         WHERE a.beneficiary_id = ? AND a.assignment_status = 'assigned'
           AND NOT EXISTS (SELECT 1 FROM module_certificates c WHERE c.user_id = a.beneficiary_id AND c.module_id = a.module_id)`,
        [id]
      );
      if (learning.length) {
        result = { refuse: 409, message: `${user.full_name} is still learning ${learning.map((row) => `“${row.title}”`).join(', ')}. They can become a specialist once they finish.` };
      } else {
        // Their applications and suggested topics go; finished topics stay as a record.
        await connection.query("DELETE FROM elevate_module_assignments WHERE beneficiary_id = ? AND assignment_status <> 'assigned'", [id]);
        await connection.query("UPDATE users SET user_type = 'specialist', specialist_role = ? WHERE id = ?", [req.body.role, id]);
        result = { name: user.full_name, label: ROLE_LABELS[req.body.role] };
      }
    } else {
      const [[learners]] = await connection.query(
        `SELECT COUNT(*) AS n FROM elevate_module_assignments a
         WHERE a.specialist_id = ? AND a.assignment_status = 'assigned'
           AND NOT EXISTS (SELECT 1 FROM module_certificates c WHERE c.user_id = a.beneficiary_id AND c.module_id = a.module_id)`,
        [id]
      );
      if (Number(learners.n)) {
        result = { refuse: 409, message: `${user.full_name} still teaches ${learners.n} ${Number(learners.n) === 1 ? 'learner' : 'learners'}. They can become a beneficiary once those learners finish.` };
      } else {
        await connection.query('DELETE FROM phase_specialists WHERE specialist_id = ?', [id]);
        await connection.query("UPDATE users SET user_type = 'beneficiary', specialist_role = NULL WHERE id = ?", [id]);
        result = { name: user.full_name, label: 'beneficiary' };
      }
    }
    if (result.refuse) await connection.rollback(); else await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  if (result.refuse) return res.status(result.refuse).json({ success: false, message: result.message });
  await logActivity({ userId: req.user.id, action: 'specialist_account', targetUserId: id, details: `Made ${result.name} a ${result.label}` });
  // Applications to a former specialist find someone else; a former specialist's topics are matched as a beneficiary.
  recomputeAssignmentsForSpecialist().catch((error) => console.error('Re-matching after switching account type failed:', error.message));
  res.json({
    success: true,
    message: target === 'specialist'
      ? `${result.name} is now a specialist (${result.label}). Next time they open iELEVATE they get the specialist dashboard and choose the topics they teach.`
      : `${result.name} is now a beneficiary. Next time they open iELEVATE they get the beneficiary dashboard.`,
  });
}

module.exports = {
  setUserType,
  ROLES, ROLE_LABELS, createSpecialist, updateSpecialist, listInvites, createInvite, revokeInvite, findInvite, getInvite,
};
