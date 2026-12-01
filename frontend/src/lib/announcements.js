// Which announcements this person has seen: the newest id they've seen, kept
// in this browser. Opening the Announcements page (or dismissing one on the
// dashboard) marks them seen; the sidebar badge counts the newer ones.
const key = (userId) => `announcements-seen:${userId}`;

export function lastSeenAnnouncement(userId) {
  try {
    return Number(localStorage.getItem(key(userId))) || 0;
  } catch {
    return 0;
  }
}

export function markAnnouncementsSeen(userId, newestId) {
  if (!userId || !newestId || newestId <= lastSeenAnnouncement(userId)) return;
  try {
    localStorage.setItem(key(userId), String(newestId));
  } catch {
    // Private window or blocked storage: the badge just stays.
  }
  window.dispatchEvent(new Event('announcements-seen'));
}

export function unseenCount(announcements, userId) {
  const seen = lastSeenAnnouncement(userId);
  return announcements.filter((item) => item.id > seen).length;
}

export function announcementDate(value) {
  return new Date(value).toLocaleString([], { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
