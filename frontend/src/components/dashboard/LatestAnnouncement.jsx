import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { announcementDate, lastSeenAnnouncement, markAnnouncementsSeen } from '../../lib/announcements';

// The newest announcement this person hasn't seen, at the top of the dashboard,
// until they dismiss it or open Announcements. Nothing shows when all are seen.
export default function LatestAnnouncement() {
  const { user } = useAuth();
  const { socket } = useSocket() || {};
  const [latest, setLatest] = useState(null);
  const [newCount, setNewCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/announcements');
      const seen = lastSeenAnnouncement(user?.id);
      const unseen = response.data.data.filter((item) => item.id > seen);
      setLatest(unseen[0] || null);
      setNewCount(unseen.length);
    } catch {
      setLatest(null);
    }
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener('announcements-seen', load);
    if (!socket) return () => window.removeEventListener('announcements-seen', load);
    const onNotification = (notification) => {
      if (['announcement', 'announcement_changed'].includes(notification.type)) load();
    };
    socket.on('notification:new', onNotification);
    return () => {
      window.removeEventListener('announcements-seen', load);
      socket.off('notification:new', onNotification);
    };
  }, [socket, load]);

  if (!latest) return null;
  return (
    <section aria-label="New announcement" className="mb-5 rounded-2xl border border-accent-200 bg-accent-50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-accent-700">
            New announcement{newCount > 1 ? ` · ${newCount} new` : ''}
          </p>
          <h2 className="mt-0.5 text-[17px] font-semibold text-slate-900">{latest.title}</h2>
          <p className="text-xs text-slate-500">{announcementDate(latest.createdAt)}</p>
        </div>
        <button type="button" onClick={() => markAnnouncementsSeen(user?.id, latest.id)} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          Dismiss
        </button>
      </div>
      <p className="mt-2 line-clamp-4 whitespace-pre-line break-words text-sm leading-6 text-slate-700">{latest.body}</p>
      <Link to="/announcements" className="mt-2 inline-block text-sm font-semibold text-brand-600 hover:underline">
        {newCount > 1 ? 'See all announcements' : 'Open announcements'} →
      </Link>
    </section>
  );
}
