const { pool } = require('../config/db');
const { programAnalytics } = require('../lib/elevateAnalytics');
const { logActivity } = require('../lib/activityLog');
const { recomputeAssignmentsForSpecialist } = require('../services/elevateAssignmentService');

const ADMIN_ROLES = ['admin', 'moderator'];

// Suspend or activate. Deleting and restoring have their own routes below.
async function updateUserStatus(req, res) {
  const { userId } = req.params;
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }
  // Locking yourself out would leave nobody to undo it.
  if (String(userId) === String(req.user.id)) {
    return res.status(400).json({ success: false, message: 'You cannot change the status of your own account.' });
  }
  const [[account]] = await pool.query('SELECT status FROM users WHERE id = ?', [userId]);
  if (!account) return res.status(404).json({ success: false, message: 'User not found' });
  if (account.status === 'deleted') {
    return res.status(409).json({ success: false, message: 'This account is deleted. Restore it instead.' });
  }
  await pool.query('UPDATE users SET status = ? WHERE id = ?', [status, userId]);
  res.json({ success: true, message: `User status updated to ${status}` });
}

// Checks shared by delete and restore. Returns { account } or { refuse, message }.
async function findManagedAccount(req, connection) {
  if (String(req.params.userId) === String(req.user.id)) {
    return { refuse: 400, message: 'You cannot delete or restore your own account.' };
  }
  const [[account]] = await connection.query(
    'SELECT id, full_name, email, deleted_email, role, user_type, status FROM users WHERE id = ? FOR UPDATE',
    [req.params.userId]
  );
  if (!account) return { refuse: 404, message: 'User not found' };
  // The built-in admin is recreated from ADMIN_USERNAME whenever the server starts.
  if (process.env.ADMIN_USERNAME && [account.email, account.deleted_email].includes(process.env.ADMIN_USERNAME)) {
    return { refuse: 409, message: 'The built-in admin account cannot be deleted.' };
  }
  if (ADMIN_ROLES.includes(account.role) && req.user.role !== 'admin') {
    return { refuse: 403, message: 'Only an admin can delete or restore another admin or moderator.' };
  }
  return { account };
}

// Deletes an account but keeps its records: they can't sign in, they drop out
// of lists, matching and upcoming sessions, and their email is freed so they
// can sign up again. Certificates, past sessions and test results stay in the
// reports. An admin can restore the account.
async function deleteUser(req, res) {
  const connection = await pool.getConnection();
  let account;
  try {
    await connection.beginTransaction();
    const found = await findManagedAccount(req, connection);
    if (found.refuse) {
      await connection.rollback();
      return res.status(found.refuse).json({ success: false, message: found.message });
    }
    account = found.account;
    if (account.status === 'deleted') {
      await connection.rollback();
      return res.status(409).json({ success: false, message: `${account.full_name}'s account is already deleted.` });
    }
    // The original email moves to deleted_email; the placeholder keeps users.email unique.
    await connection.query(
      `UPDATE users SET status = 'deleted', deleted_email = email, email = ?, deleted_at = NOW() WHERE id = ?`,
      [`deleted-${account.id}@deleted.invalid`, account.id]
    );
    // Upcoming face-to-face sessions they're in won't happen.
    await connection.query(
      `UPDATE module_sessions SET status = 'cancelled'
       WHERE status IN ('pending', 'confirmed') AND ends_at > NOW() AND (beneficiary_id = ? OR specialist_id = ?)`,
      [account.id, account.id]
    );
    await connection.query(
      `DELETE sa FROM module_session_attendees sa JOIN module_sessions s ON s.id = sa.session_id
       WHERE sa.beneficiary_id = ? AND s.status IN ('pending', 'confirmed') AND s.ends_at > NOW()`,
      [account.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  // A specialist's applicants and current learners go back to choosing another
  // specialist (completed topics keep their certificate).
  if (account.user_type === 'specialist') await recomputeAssignmentsForSpecialist();
  await logActivity({ userId: req.user.id, action: 'account_deleted', targetUserId: account.id, details: account.email });
  res.json({ success: true, message: `${account.full_name}'s account was deleted. You can restore it from the Deleted filter.` });
}

// Brings a deleted account back with its email, unless someone has signed up
// with that email since.
async function restoreUser(req, res) {
  const connection = await pool.getConnection();
  let account;
  try {
    await connection.beginTransaction();
    const found = await findManagedAccount(req, connection);
    if (found.refuse) {
      await connection.rollback();
      return res.status(found.refuse).json({ success: false, message: found.message });
    }
    account = found.account;
    if (account.status !== 'deleted') {
      await connection.rollback();
      return res.status(409).json({ success: false, message: `${account.full_name}'s account isn't deleted.` });
    }
    // Accounts deleted before deleted_email existed still hold their email.
    const email = account.deleted_email || account.email;
    const [taken] = await connection.query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, account.id]);
    if (taken.length) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: `Someone has signed up with ${email} since this account was deleted, so it can't be restored.` });
    }
    await connection.query(
      `UPDATE users SET status = 'active', email = ?, deleted_email = NULL, deleted_at = NULL WHERE id = ?`,
      [email, account.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  // A restored specialist can be matched again.
  if (account.user_type === 'specialist') await recomputeAssignmentsForSpecialist();
  await logActivity({ userId: req.user.id, action: 'account_restored', targetUserId: account.id });
  res.json({ success: true, message: `${account.full_name}'s account was restored. They can sign in again.` });
}

// Program analytics: new (incoming), ongoing and completed learners per topic,
// and each specialist's counts and weekly trend.
async function analytics(req, res) {
  res.json({ success: true, data: await programAnalytics() });
}

module.exports = { analytics, updateUserStatus, deleteUser, restoreUser };
