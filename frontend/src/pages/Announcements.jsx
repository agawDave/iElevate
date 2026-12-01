import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/layout/AppLayout';
import PageHeader from '../components/layout/PageHeader';
import AnnouncementCard from '../components/AnnouncementCard';
import EmptyState from '../components/ui/EmptyState';
import { SkeletonLines } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import axiosClient from '../api/axiosClient';
import { lastSeenAnnouncement, markAnnouncementsSeen } from '../lib/announcements';

// Everyone's Announcements page: what the admin posted, newest first. The ones
// that are new since the last visit are marked, and opening the page sees them.
export default function Announcements() {
  const { user } = useAuth();
  const { socket } = useSocket() || {};
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  // What was new when the page opened, so the marks stay while it's open.
  const [seenBefore] = useState(() => lastSeenAnnouncement(user?.id));

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/announcements');
      setItems(response.data.data);
      setError('');
      markAnnouncementsSeen(user?.id, response.data.data[0]?.id);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the announcements.');
    }
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);

  // A new or changed announcement while the page is open shows at once.
  useEffect(() => {
    if (!socket) return undefined;
    const onNotification = (notification) => {
      if (['announcement', 'announcement_changed'].includes(notification.type)) load();
    };
    socket.on('notification:new', onNotification);
    return () => socket.off('notification:new', onNotification);
  }, [socket, load]);

  return (
    <AppLayout>
      <PageHeader title="Announcements" subtitle="News and updates from the ELEVATE program." />
      {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!items && !error && <SkeletonLines lines={6} label="Loading announcements…" className="rounded-2xl border border-stone-200 bg-white p-6" />}
      {items && !items.length && (
        <div className="rounded-2xl border border-stone-200 bg-white">
          <EmptyState icon="inbox" className="py-10" title="No announcements yet">When the program posts an update, you&apos;ll see it here.</EmptyState>
        </div>
      )}
      {items?.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => <AnnouncementCard key={item.id} announcement={item} isNew={item.id > seenBefore} />)}
        </div>
      )}
    </AppLayout>
  );
}
