const { verifyAccessToken } = require('../config/jwt');
const { pool } = require('../config/db');

const ADMIN_ROLES = ['admin', 'moderator'];

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Missing access token' });
  }

  try {
    req.user = verifyAccessToken(token); // { id, role, uuid }
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    next();
  };
}

// The admin builds a module's content for a specialist: the request carries
// X-Act-As-Specialist: <id>, and on the routes that use this (a module's
// details, materials and pre/post-test) it runs as that specialist, so the
// content is theirs. req.actingAdmin keeps the admin who sent it. Without the
// header the request is unchanged.
async function actAsSpecialist(req, res, next) {
  const raw = req.headers['x-act-as-specialist'];
  if (raw === undefined || raw === '') return next();
  try {
    if (!ADMIN_ROLES.includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Only the admin can work on a specialist’s module.' });
    }
    const specialistId = Number(raw);
    let specialist = null;
    if (Number.isInteger(specialistId) && specialistId > 0) {
      [[specialist]] = await pool.query(
        `SELECT id, uuid, role FROM users
         WHERE id = ? AND user_type = 'specialist' AND status = 'active' AND role NOT IN ('admin', 'moderator')`,
        [specialistId]
      );
    }
    if (!specialist) return res.status(404).json({ success: false, message: 'That specialist was not found or is no longer active.' });
    req.actingAdmin = req.user;
    req.user = { id: specialist.id, role: specialist.role, uuid: specialist.uuid };
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { requireAuth, requireRole, actAsSpecialist, ADMIN_ROLES };
