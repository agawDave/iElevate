const { pool } = require('../config/db');

// Announcements: the admin posts to everyone in iELEVATE (beneficiaries and
// specialists). Everyone signed in can read them; a new one pops up live.
const LIMITS = { title: 160, body: 4000, list: 50 };

function dto(row) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    authorName: row.author_name || 'Admin',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: new Date(row.updated_at) - new Date(row.created_at) > 60 * 1000,
  };
}

async function findAnnouncement(id) {
  const [[row]] = await pool.query(
    `SELECT a.*, u.full_name AS author_name FROM announcements a
     LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?`,
    [id]
  );
  return row || null;
}

function readFields(body = {}) {
  const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!title) return { error: 'Give the announcement a title.' };
  if (title.length > LIMITS.title) return { error: `Keep the title under ${LIMITS.title} characters.` };
  if (!text) return { error: 'Write the announcement.' };
  if (text.length > LIMITS.body) return { error: `Keep the announcement under ${LIMITS.body} characters.` };
  return { value: { title, body: text } };
}

// Everyone online hears about it: a new one pops up, a change refreshes the list.
function broadcast(app, payload) {
  const io = app.get('io');
  if (io) io.emit('notification:new', payload);
}

// Newest first.
async function listAnnouncements(req, res) {
  const [rows] = await pool.query(
    `SELECT a.*, u.full_name AS author_name FROM announcements a
     LEFT JOIN users u ON u.id = a.created_by
     ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    [LIMITS.list]
  );
  res.json({ success: true, data: rows.map(dto) });
}

async function createAnnouncement(req, res) {
  const fields = readFields(req.body);
  if (fields.error) return res.status(400).json({ success: false, message: fields.error });
  const [result] = await pool.query(
    'INSERT INTO announcements (title, body, created_by) VALUES (?, ?, ?)',
    [fields.value.title, fields.value.body, req.user.id]
  );
  const announcement = dto(await findAnnouncement(result.insertId));
  broadcast(req.app, {
    type: 'announcement',
    id: announcement.id,
    senderName: 'Announcement',
    moduleTitle: announcement.title,
    body: announcement.body,
    link: '/announcements',
  });
  res.status(201).json({ success: true, message: 'Posted. Everyone can see it now.', data: announcement });
}

async function updateAnnouncement(req, res) {
  const fields = readFields(req.body);
  if (fields.error) return res.status(400).json({ success: false, message: fields.error });
  const [result] = await pool.query(
    'UPDATE announcements SET title = ?, body = ? WHERE id = ?',
    [fields.value.title, fields.value.body, req.params.announcementId]
  );
  if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Announcement not found.' });
  broadcast(req.app, { type: 'announcement_changed' });
  res.json({ success: true, message: 'Announcement updated.', data: dto(await findAnnouncement(req.params.announcementId)) });
}

async function deleteAnnouncement(req, res) {
  const [result] = await pool.query('DELETE FROM announcements WHERE id = ?', [req.params.announcementId]);
  if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Announcement not found.' });
  broadcast(req.app, { type: 'announcement_changed' });
  res.json({ success: true, message: 'Announcement deleted.' });
}

module.exports = { listAnnouncements, createAnnouncement, updateAnnouncement, deleteAnnouncement, LIMITS };
