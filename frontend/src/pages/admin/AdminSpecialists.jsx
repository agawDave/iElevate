import { useEffect, useState } from 'react';
import AppLayout from '../../components/layout/AppLayout';
import axiosClient from '../../api/axiosClient';
import { WeeklyTrendChart } from '../../components/charts/PipelineCharts';
import { SkeletonLines } from '../../components/ui/Skeleton';
import DirectChatPanel, { MessageButton } from '../../components/chat/DirectChatPanel';
import { InvitesPanel, SpecialistFormPanel } from '../../components/admin/SpecialistAccounts';
import { headerButtonClass, headerPrimaryClass } from '../../components/layout/PageHeader';
import { SEX_LABELS, SPECIALIST_ROLE_LABELS } from '../../lib/profileLabels';
import {
  AdminHeader,
  DetailPanel,
  DetailRow,
  DirectoryTable,
  Pagination,
  ProfileHeader,
  SearchBox,
  StatusBadge,
  formatDate,
  orNotSet,
  useDirectory,
} from '../../components/admin/Directory';

const PROGRESS = { incoming: 'Incoming', ongoing: 'Ongoing', completed: 'Completed' };
const PROGRESS_STYLES = { incoming: 'text-accent-600', ongoing: 'text-brand-600', completed: 'text-emerald-700' };
const LEVEL_LABELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' };
// Signed up with an invite link, or the project leader created the account.
const joinedThrough = (person) => (Number(person.joined_by_invite) ? 'Invite' : 'Added by project leader');

function SpecialistDetail({ id, onChat, onSwitched }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [learnerFilter, setLearnerFilter] = useState('');
  useEffect(() => {
    setData(null);
    axiosClient.get(`/admin/specialists/${id}`)
      .then((response) => setData(response.data.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Unable to load this specialist.'));
  }, [id]);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <SkeletonLines lines={8} label="Loading this specialist…" />;
  const learners = data.learners.filter((learner) => !learnerFilter
    || `${learner.name} ${learner.topic}`.toLowerCase().includes(learnerFilter.toLowerCase()));
  return (
    <div className="space-y-6">
      <ProfileHeader name={data.full_name} email={data.email} src={data.avatar_url} status={data.status} />
      <div className="flex flex-wrap items-center gap-2">
        <MessageButton userId={id} onOpen={onChat} />
      </div>
      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-accent-600">Profile</h3>
        <dl>
          <DetailRow label="Complete name">{data.full_name}</DetailRow>
          <DetailRow label="Email address">{data.email}</DetailRow>
          <DetailRow label="Contact no.">{data.mobile_number}</DetailRow>
          <DetailRow label="Gender">{SEX_LABELS[data.sex]}</DetailRow>
          <DetailRow label="Role">{SPECIALIST_ROLE_LABELS[data.specialist_role]}</DetailRow>
          <DetailRow label="Joined through">{joinedThrough(data)}</DetailRow>
          <DetailRow label="Status"><StatusBadge status={data.status} /></DetailRow>
          <DetailRow label="Organization">{data.school_or_org}</DetailRow>
          <DetailRow label="Face-to-face area">{[data.barangay && `Brgy. ${data.barangay}`, data.city, data.province].filter(Boolean).join(', ')}</DetailRow>
          <DetailRow label="Teaches by">{data.learning_modes.join(', ').replace(/_/g, '-')}</DetailRow>
          <DetailRow label="Joined">{formatDate(data.created_at)}</DetailRow>
          <DetailRow label="Last login">{formatDate(data.last_login_at)}</DetailRow>
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-accent-600">Learners</h3>
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          {Object.entries(PROGRESS).map(([key, label]) => (
            <div key={key} className="rounded-lg border border-stone-200 p-2">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="text-xl font-extrabold text-brand-600">{data.summary[key]}</p>
            </div>
          ))}
        </div>
        <h4 className="mb-1 text-sm font-semibold">Weekly trend</h4>
        <div className="mb-4 rounded-lg border border-stone-200 p-3">
          <WeeklyTrendChart trend={data.trend} />
        </div>
        <h4 className="mb-1 text-sm font-semibold">Topics</h4>
        <ul className="mb-4 divide-y divide-stone-100 rounded-lg border border-stone-200">
          {data.topics.map((topic) => (
            <li key={topic.module_id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{topic.title}</span>
                <span className="block text-xs text-slate-500">
                  {[LEVEL_LABELS[topic.proficiency], topic.max_learners ? `limit ${topic.max_learners}` : null].filter(Boolean).join(' · ') || 'No teaching details yet'}
                </span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-slate-600">{topic.incoming} / {topic.ongoing} / {topic.completed}</span>
            </li>
          ))}
          {!data.topics.length && <li className="px-3 py-2 text-sm text-slate-500">No topics registered yet.</li>}
        </ul>
        {data.learners.length > 0 && (
          <>
            <input
              type="search"
              value={learnerFilter}
              onChange={(event) => setLearnerFilter(event.target.value)}
              placeholder="Find a learner or topic…"
              aria-label="Find a learner"
              className="mb-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
              {learners.map((learner) => (
                <li key={`${learner.name}-${learner.topic}`} className="flex justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0"><span className="block truncate font-medium">{learner.name}</span><span className="block truncate text-xs text-slate-500">{learner.topic}</span></span>
                  <span className={`shrink-0 text-xs font-semibold ${PROGRESS_STYLES[learner.status]}`}>{PROGRESS[learner.status]}</span>
                </li>
              ))}
              {!learners.length && <li className="px-3 py-2 text-sm text-slate-500">No learners match.</li>}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

export default function AdminSpecialists() {
  const { rows, pagination, loading, error, params, setParam, reload } = useDirectory('/admin/specialists', { sort: 'name' });
  const [selected, setSelected] = useState(null);
  const [chat, setChat] = useState(null);
  const [form, setForm] = useState(null); // { mode: 'add' | 'invite' }
  const [invitesOpen, setInvitesOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const visibleRows = params.joined === 'invite'
    ? rows.filter((row) => Number(row.joined_by_invite) === 1)
    : params.joined === 'added'
      ? rows.filter((row) => Number(row.joined_by_invite) === 0)
      : rows;

  // As in the mockup: name, email, contact no., gender, role and how they joined.
  // Topics, learners and last login are in the View panel (click the name).
  const columns = [
    {
      key: 'name',
      label: 'Name',
      render: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={(event) => { event.stopPropagation(); setSelected(row); }} className="text-left font-bold text-brand-800 hover:underline">{row.full_name}</button>
          {row.status !== 'active' && <StatusBadge status={row.status} />}
          {row.unread_messages > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{row.unread_messages}<span className="sr-only"> unread messages</span></span>}
        </span>
      ),
    },
    { key: 'email', label: 'Email address', render: (row) => <span className="text-slate-700 [overflow-wrap:anywhere]">{row.email}</span> },
    { key: 'mobile', label: 'Contact no.', render: (row) => <span className="whitespace-nowrap text-slate-700">{orNotSet(row.mobile_number)}</span> },
    { key: 'sex', label: 'Gender', render: (row) => <span className="whitespace-nowrap text-slate-700">{orNotSet(SEX_LABELS[row.sex])}</span> },
    { key: 'role', label: 'Role', render: (row) => <span className="whitespace-nowrap text-slate-700">{orNotSet(SPECIALIST_ROLE_LABELS[row.specialist_role])}</span> },
    { key: 'joined', label: 'Joined through', render: (row) => <span className="text-slate-700">{joinedThrough(row)}</span> },
  ];

  return (
    <AppLayout>
      <AdminHeader
        title="Specialists"
        meta="They join through an invite, or the project leader adds them."
        actions={(
          <>
            <button type="button" onClick={() => { setNotice(''); setInvitesOpen(true); }} className={headerButtonClass}>See sent invites</button>
            <button type="button" onClick={() => { setNotice(''); setForm({ mode: 'invite' }); }} className={headerButtonClass}>Invite specialist</button>
            <button type="button" onClick={() => { setNotice(''); setForm({ mode: 'add' }); }} className={headerPrimaryClass}>+ Add specialist</button>
          </>
        )}
      >
        <SearchBox value={params.q} onChange={(value) => setParam('q', value)} placeholder="Name, email, city or topic…" label="Search specialists" />
        {[
          { value: 'invite', title: 'Invited' },
          { value: 'added', title: 'Added' },
        ].map((filter) => {
          const selected = params.joined === filter.value;
          return (
            <button
              key={filter.value}
              type="button"
              aria-pressed={selected}
              onClick={() => setParam('joined', selected ? '' : filter.value)}
              className={`w-full shrink-0 rounded-lg border px-3 py-2 text-left text-sm transition focus:outline-none focus:ring-2 focus:ring-accent-500 sm:w-36 ${selected ? 'border-accent-500 bg-white text-brand-900' : 'border-white/30 bg-white/10 text-white hover:bg-white/15'}`}
            >
              {filter.title}
            </button>
          );
        })}
      </AdminHeader>
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <DirectoryTable
          columns={columns}
          rows={visibleRows}
          loading={loading}
          error={error}
          onRowClick={(row) => setSelected(row)}
          showView={false}
          selectedKey={selected?.id}
          emptyText={params.q ? `No specialist matches “${params.q}”.` : params.joined ? 'No specialists match this filter.' : 'No specialists yet. Invite one, or add their account yourself.'}
        />
        <Pagination pagination={pagination} onPage={(page) => setParam('page', String(page))} noun="specialists" />
      </section>

      <DetailPanel open={Boolean(selected)} title={selected?.full_name || ''} onClose={() => setSelected(null)}>
        {selected && <SpecialistDetail id={selected.id} onChat={setChat} onSwitched={(message) => { setSelected(null); setNotice(message); reload(); window.dispatchEvent(new Event('admin-counts-changed')); }} />}
      </DetailPanel>
      {invitesOpen && !form && <InvitesPanel onClose={() => setInvitesOpen(false)} onInvite={() => setForm({ mode: 'invite' })} />}
      {form && (
        <SpecialistFormPanel
          key={form.mode}
          mode={form.mode}
          onClose={() => setForm(null)}
          // Add and invite stay open to show the password or link.
          onSaved={reload}
        />
      )}
      {chat && <DirectChatPanel conversation={chat} subtitle="Specialist" onClose={() => { setChat(null); reload(); }} onChanged={() => window.dispatchEvent(new Event('admin-counts-changed'))} />}
    </AppLayout>
  );
}
