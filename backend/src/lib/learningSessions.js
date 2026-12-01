const { pool } = require('../config/db');

// An online session is one time a beneficiary worked on a specialist's module
// online: opened the module page ('module_opened'), took the pre-test
// ('pre_test'), answered an activity ('activity') or took the post-test
// ('post_test'). Each one is its own session. (Face-to-face
// sessions are booked, in module_sessions.)
async function recordLearningSession({ moduleId, beneficiaryId, specialistId, kind }) {
  if (!moduleId || !beneficiaryId || !specialistId) return;
  try {
    await pool.query(
      'INSERT INTO learning_sessions (module_id, beneficiary_id, specialist_id, kind) VALUES (?, ?, ?, ?)',
      [moduleId, beneficiaryId, specialistId, kind]
    );
  } catch (error) {
    // The answer or test is already saved; a missed session record mustn't undo it.
    console.error('Could not record the online session:', error.message);
  }
}

// Opening the module page. Opening it again within a minute (a reload, or the
// page loading twice) is the same visit, not another session.
async function recordModuleOpened({ moduleId, beneficiaryId, specialistId }) {
  try {
    const [recent] = await pool.query(
      `SELECT 1 FROM learning_sessions WHERE beneficiary_id = ? AND module_id = ? AND kind = 'module_opened'
         AND held_at > NOW() - INTERVAL 1 MINUTE LIMIT 1`,
      [beneficiaryId, moduleId]
    );
    if (recent.length) return;
  } catch (error) {
    console.error('Could not check recent module visits:', error.message);
    return;
  }
  await recordLearningSession({ moduleId, beneficiaryId, specialistId, kind: 'module_opened' });
}

module.exports = { recordLearningSession, recordModuleOpened };
