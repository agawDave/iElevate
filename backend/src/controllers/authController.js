const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../config/db');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../config/jwt');
const { logActivity } = require('../lib/activityLog');
const { findInvite } = require('./specialistAccountController');

// Beneficiaries sign up on their own. Specialists sign up only with an invite
// link from the admin (project leader), for the email on the invite; or the
// admin creates their account (specialistAccountController).
async function register(req, res) {
  const { fullName, password, schoolOrOrg, userType, inviteToken } = req.body;
  const email = String(req.body.email).trim().toLowerCase();
  if (userType === 'specialist' && !inviteToken) {
    return res.status(403).json({ success: false, message: 'Specialists join with an invite link from the project leader. Ask them for one.' });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const uuid = uuidv4();
  const connection = await pool.getConnection();
  let result;
  let resolvedUserType = 'beneficiary';
  try {
    await connection.beginTransaction();
    let invite = null;
    if (inviteToken) {
      invite = await findInvite(inviteToken, connection);
      if (!invite) {
        await connection.rollback();
        return res.status(410).json({ success: false, message: 'This invite link has expired, was already used, or was cancelled. Ask the project leader for a new one.' });
      }
      if (invite.email !== email) {
        await connection.rollback();
        return res.status(400).json({ success: false, message: `This invite is for ${invite.email}. Sign up with that email address.` });
      }
      resolvedUserType = 'specialist';
    }
    const [existing] = await connection.query('SELECT id FROM users WHERE email = ? OR deleted_email = ?', [email, email]);
    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }
    [result] = await connection.query(
      `INSERT INTO users (uuid, full_name, email, password_hash, school_or_org, user_type, specialist_role, oauth_provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'local')`,
      [uuid, fullName, email, passwordHash, schoolOrOrg || null, resolvedUserType, invite?.specialist_role || null]
    );
    if (invite) await connection.query('UPDATE specialist_invites SET used_at = NOW(), used_by = ? WHERE id = ?', [result.insertId, invite.id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const tokenPayload = { id: result.insertId, uuid, role: 'user' };
  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = signRefreshToken(tokenPayload);
  const user = { id: result.insertId, uuid, fullName, email, role: 'user', userType: resolvedUserType };

  await logActivity({ userId: result.insertId, action: 'registered', details: `Joined as ${resolvedUserType}` });
  res.status(201).json({ success: true, data: { accessToken, refreshToken, user } });
}

async function login(req, res) {
  const { email, password } = req.body;

  const [rows] = await pool.query(
    'SELECT id, uuid, full_name, email, password_hash, role, user_type, status FROM users WHERE email = ?',
    [email]
  );
  const dbUser = rows[0];

  if (!dbUser || !dbUser.password_hash) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }
  if (dbUser.status !== 'active') {
    const [admins] = await pool.query(
      `SELECT full_name, email FROM users
       WHERE role = 'admin' AND status = 'active'
       ORDER BY id ASC LIMIT 1`
    );
    return res.status(403).json({
      success: false,
      message: `Account is ${dbUser.status}`,
      accountStatus: dbUser.status,
      adminContact: admins[0] || null,
    });
  }

  const match = await bcrypt.compare(password, dbUser.password_hash);
  if (!match) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [dbUser.id]);
  await logActivity({ userId: dbUser.id, action: 'login' });

  const payload = { id: dbUser.id, uuid: dbUser.uuid, role: dbUser.role };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  res.json({
    success: true,
    data: {
      accessToken,
      refreshToken,
      user: {
        id: dbUser.id,
        fullName: dbUser.full_name,
        email: dbUser.email,
        role: dbUser.role,
        userType: dbUser.user_type,
      },
    },
  });
}

async function refresh(req, res) {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ success: false, message: 'refreshToken is required' });
  }
  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
  }
  // A suspended or deleted account stops here instead of staying signed in for days.
  // So does a sign-in from before a password change or reset (both times from this
  // server's clock, compared in MySQL so the time zone matches).
  const [[account]] = await pool.query(
    'SELECT status, role, password_changed_at > FROM_UNIXTIME(?) AS signed_out FROM users WHERE id = ?',
    [decoded.iat, decoded.id]
  );
  if (!account || account.status !== 'active') {
    return res.status(401).json({ success: false, message: 'This account can no longer sign in.' });
  }
  if (Number(account.signed_out)) {
    return res.status(401).json({ success: false, message: 'Your password was changed. Please log in again.' });
  }
  const payload = { id: decoded.id, uuid: decoded.uuid, role: account.role };
  const accessToken = signAccessToken(payload);
  res.json({ success: true, data: { accessToken } });
}

module.exports = { register, login, refresh };
