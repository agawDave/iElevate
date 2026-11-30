// Where a beneficiary stands on a topic today (the Progress report's steps),
// and why the admin should look at it (Needs attention).

const DAY = 24 * 60 * 60 * 1000;
const STEPS = ['waiting', 'preTest', 'materials', 'postTest', 'certified'];
const WAITING_DAYS = 7;
const INACTIVE_DAYS = 14;

// status: the assignment's ('pending' = applied, not accepted yet; 'assigned' = accepted).
function progressStep({ status, completedAt, postTestOpenedAt, preTestTaken }) {
  if (status === 'pending') return 'waiting';
  if (completedAt) return 'certified';
  if (postTestOpenedAt) return 'postTest';
  return preTestTaken ? 'materials' : 'preTest';
}

// { reason, days } or null. Reasons: 'not_marked' (post-test taken, no certificate
// yet), 'waiting' (applied over 7 days ago), 'inactive' (accepted, nothing done on
// the topic for over 14 days).
function attentionReason({ step, appliedAt, assignedAt, lastActivityAt, postTestTaken }, now = Date.now()) {
  const daysSince = (time) => Math.floor((now - time) / DAY);
  if (step === 'certified') return null;
  if (step === 'waiting') {
    const days = appliedAt ? daysSince(new Date(appliedAt).getTime()) : 0;
    return days > WAITING_DAYS ? { reason: 'waiting', days } : null;
  }
  if (postTestTaken) return { reason: 'not_marked', days: null };
  const lastSeen = Math.max(new Date(lastActivityAt || 0).getTime(), new Date(assignedAt || 0).getTime());
  const days = lastSeen ? daysSince(lastSeen) : 0;
  return days > INACTIVE_DAYS ? { reason: 'inactive', days } : null;
}

module.exports = { STEPS, progressStep, attentionReason };
