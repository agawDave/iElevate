const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const { storageDirectory } = require('../config/storage');
const { programAnalytics } = require('../lib/elevateAnalytics');
const { logActivity } = require('../lib/activityLog');
const { recomputeAssignmentsForSpecialist } = require('../services/elevateAssignmentService');
const { temporaryPassword } = require('./specialistAccountController');
const bcrypt = require('bcrypt');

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

// Someone forgot their password: the admin gets a new temporary password to
// give them (shown once, like when adding a specialist). They change it in Profile.
async function resetPassword(req, res) {
  if (String(req.params.userId) === String(req.user.id)) {
    return res.status(400).json({ success: false, message: 'You can’t reset your own password here.' });
  }
  const [[account]] = await pool.query('SELECT id, full_name, email, role, status FROM users WHERE id = ?', [req.params.userId]);
  if (!account) return res.status(404).json({ success: false, message: 'User not found' });
  if (account.status === 'deleted') {
    return res.status(409).json({ success: false, message: `${account.full_name}'s account is deleted. Restore it first.` });
  }
  // The built-in admin's password comes from ADMIN_PASSWORD whenever the server starts.
  if (process.env.ADMIN_USERNAME && account.email === process.env.ADMIN_USERNAME) {
    return res.status(409).json({ success: false, message: 'The built-in admin’s password is set on the server (ADMIN_PASSWORD).' });
  }
  if (ADMIN_ROLES.includes(account.role) && req.user.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Only an admin can reset another admin’s or moderator’s password.' });
  }
  const password = temporaryPassword();
  // password_changed_at signs out their open sessions (see refresh in authController);
  // it uses this server's clock, like the sign-in tokens it's compared with.
  await pool.query('UPDATE users SET password_hash = ?, password_changed_at = FROM_UNIXTIME(?) WHERE id = ?', [await bcrypt.hash(password, 12), Math.floor(Date.now() / 1000), account.id]);
  await logActivity({ userId: req.user.id, action: 'password_reset', targetUserId: account.id });
  res.json({ success: true, message: `${account.full_name}'s password was reset.`, data: { temporaryPassword: password } });
}

// Erases a deleted account for good: its rows go with it (every foreign key to
// users cascades or clears), then its uploaded files. Certificates it issued
// stay with the beneficiaries. This can't be undone.
async function purgeUser(req, res) {
  const connection = await pool.getConnection();
  let account;
  let files;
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
      return res.status(409).json({ success: false, message: `Delete ${account.full_name}'s account first. Then it can be deleted permanently from the Deleted filter.` });
    }
    const id = account.id;
    [files] = await connection.query(
      `SELECT 'certificates' AS folder, file_storage_name AS name FROM module_certificates WHERE user_id = ?
       UNION ALL SELECT 'activity-files', file_storage_name FROM module_activity_answers WHERE beneficiary_id = ?
       UNION ALL SELECT 'activity-files', file_storage_name FROM module_activities WHERE specialist_id = ?
       UNION ALL SELECT 'activity-files', ans.file_storage_name FROM module_activity_answers ans
         JOIN module_activities act ON act.id = ans.activity_id WHERE act.specialist_id = ?
       UNION ALL SELECT 'activity-files', file_storage_name FROM portfolio_items WHERE user_id = ?
       UNION ALL SELECT 'activity-files', file_storage_name FROM career_profiles WHERE user_id = ?
       UNION ALL SELECT 'module-resources', storage_filename FROM module_resources WHERE uploaded_by = ?
       UNION ALL SELECT 'uploads', SUBSTRING_INDEX(avatar_url, '/', -1) FROM users WHERE id = ? AND avatar_url LIKE '%/uploads/%'`,
      [id, id, id, id, id, id, id, id]
    );
    await connection.query('DELETE FROM users WHERE id = ?', [id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  for (const { folder, name } of files.filter((file) => file.name)) {
    // A material file can be shared with another module, and the training-design PDFs ship with the code.
    if (folder === 'module-resources') {
      if (/^elevate-phase-\d+\.pdf$/.test(name)) continue;
      const [stillUsed] = await pool.query('SELECT 1 FROM module_resources WHERE storage_filename = ? LIMIT 1', [name]);
      if (stillUsed.length) continue;
    }
    await fs.promises.unlink(path.join(storageDirectory(folder), path.basename(name))).catch((error) => {
      if (error.code !== 'ENOENT') console.error('Could not remove file of a purged account', folder, name, error.message);
    });
  }
  // Their learners go back to choosing a specialist; completed topics keep their certificate.
  if (account.user_type === 'specialist') await recomputeAssignmentsForSpecialist();
  await logActivity({ userId: req.user.id, action: 'account_purged', details: account.full_name });
  res.json({ success: true, message: `${account.full_name}'s account was deleted permanently.` });
}

// Program analytics: new (incoming), ongoing and completed learners per topic,
// and each specialist's counts and weekly trend.
async function analytics(req, res) {
  res.json({ success: true, data: await programAnalytics() });
}

module.exports = { analytics, updateUserStatus, deleteUser, restoreUser, purgeUser, resetPassword };
