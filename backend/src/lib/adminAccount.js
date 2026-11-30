const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../config/db');

// The built-in admin login. ADMIN_USERNAME (e.g. "admin") is stored in the
// email column, so admins sign in on the normal login form. Changing
// ADMIN_PASSWORD and restarting changes the admin's password.
async function ensureAdminAccount() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) return;

  const [rows] = await pool.query('SELECT id, password_hash, role, status FROM users WHERE email = ?', [username]);
  const existing = rows[0];

  if (!existing) {
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO users (uuid, full_name, email, password_hash, role, oauth_provider)
       VALUES (?, 'Administrator', ?, ?, 'admin', 'local')`,
      [uuidv4(), username, passwordHash]
    );
    console.log(`Admin account "${username}" created`);
    return;
  }

  const passwordMatches = existing.password_hash && (await bcrypt.compare(password, existing.password_hash));
  if (passwordMatches && existing.role === 'admin' && existing.status === 'active') return;

  const passwordHash = passwordMatches ? existing.password_hash : await bcrypt.hash(password, 12);
  await pool.query(
    "UPDATE users SET password_hash = ?, role = 'admin', status = 'active' WHERE id = ?",
    [passwordHash, existing.id]
  );
  console.log(`Admin account "${username}" updated`);
}

module.exports = { ensureAdminAccount };
