import { useCallback, useEffect, useRef, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import AppLayout from '../../components/layout/AppLayout';
import { AdminHeader } from '../../components/admin/Directory';
import AnnouncementCard from '../../components/AnnouncementCard';
import EmptyState from '../../components/ui/EmptyState';
import { SkeletonLines } from '../../components/ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContext';

const MAX_TITLE = 160;
const MAX_BODY = 4000;
const input = 'mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';

// Admin → Announcements: post news to everyone in iELEVATE (beneficiaries and
// specialists see it on their Announcements page and dashboard, and it pops up
// for anyone online), and edit or delete what was posted.
export default function AdminAnnouncements() {
  const confirm = useConfirm();
  const [items, setItems] = useState(null);
  const [form, setForm] = useState({ title: '', body: '' });
  const [editing, setEditing] = useState(null); // the announcement being edited
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const formRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/announcements');
      setItems(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the announcements.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  function startEdit(item) {
    setEditing(item);
    setForm({ title: item.title, body: item.body });
    setError('');
    setNotice('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelEdit() {
    setEditing(null);
    setForm({ title: '', body: '' });
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!editing && !await confirm({
      title: 'Post this announcement?',
      message: 'Every beneficiary and specialist will see it, and it pops up for anyone online now.',
      confirmLabel: 'Post to everyone',
    })) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = editing
        ? await axiosClient.put(`/admin/announcements/${editing.id}`, form)
        : await axiosClient.post('/admin/announcements', form);
      setNotice(response.data.message);
      setEditing(null);
      setForm({ title: '', body: '' });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the announcement.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(item) {
    if (!await confirm({ title: `Delete “${item.title}”?`, message: 'It disappears for everyone. This can’t be undone.', confirmLabel: 'Delete', danger: true })) return;
    setError('');
    setNotice('');
    try {
      const response = await axiosClient.delete(`/admin/announcements/${item.id}`);
      if (editing?.id === item.id) cancelEdit();
      setNotice(response.data.message);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not delete the announcement.');
    }
  }

  return (
    <AppLayout>
      <AdminHeader title="Announcements" meta="Post news and updates to every beneficiary and specialist in iELEVATE." />

      <form ref={formRef} onSubmit={submit} className="scroll-mt-4 rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-[17px] font-semibold text-slate-900">{editing ? 'Edit announcement' : 'New announcement'}</h2>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Title
          <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} maxLength={MAX_TITLE} placeholder="e.g. No face-to-face sessions on December 8" className={input} />
        </label>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Message
          <textarea value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} maxLength={MAX_BODY} rows={6} placeholder="Write the announcement. Line breaks are kept." className={`${input} leading-6`} />
        </label>
        <p className="mt-1 text-xs text-slate-500">{form.body.length} / {MAX_BODY}</p>
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !form.title.trim() || !form.body.trim()} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-bold text-brand-900 hover:bg-accent-550 disabled:opacity-50">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Post to everyone'}
          </button>
          {editing && <button type="button" onClick={cancelEdit} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>}
          {editing && <p className="text-xs text-slate-500">Changes show to everyone right away, marked “edited”.</p>}
        </div>
      </form>

      {notice && <p role="status" className="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <h2 className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Posted{items ? ` (${items.length})` : ''}</h2>
      {!items && !error && <SkeletonLines lines={5} label="Loading announcements…" className="rounded-2xl border border-stone-200 bg-white p-6" />}
      {items && !items.length && (
        <div className="rounded-2xl border border-stone-200 bg-white">
          <EmptyState icon="inbox" compact className="py-8" title="Nothing posted yet">Your announcements show here, newest first.</EmptyState>
        </div>
      )}
      <div className="space-y-3">
        {items?.map((item) => (
          <AnnouncementCard
            key={item.id}
            announcement={item}
            actions={(
              <div className="flex gap-3 text-sm font-semibold">
                <button type="button" onClick={() => startEdit(item)} className="text-brand-600 hover:underline">Edit</button>
                <button type="button" onClick={() => remove(item)} className="text-red-600 hover:underline">Delete</button>
              </div>
            )}
          />
        ))}
      </div>
    </AppLayout>
  );
}
