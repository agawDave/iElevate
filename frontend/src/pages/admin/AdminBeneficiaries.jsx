import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppLayout from '../../components/layout/AppLayout';
import axiosClient from '../../api/axiosClient';
import { formatPlace } from '../../lib/places';
import { educationText } from '../../lib/profileLabels';
import { openCertificate } from '../../lib/certificates';
import { SkeletonLines } from '../../components/ui/Skeleton';
import { CapabilityBreakdown, capabilityOf } from '../../components/skillCheck/Capability';
import SetupMatch from '../../components/SetupMatch';
import DirectChatPanel, { MessageButton } from '../../components/chat/DirectChatPanel';
import { SwitchTypeButton } from '../../components/admin/SpecialistAccounts';
import {
  AdminHeader,
  DetailRow,
  DirectoryTable,
  Pagination,
  SearchBox,
  StatusBadge,
  formatDate,
  orNotSet,
  panelButtonClass,
  useDirectory,
} from '../../components/admin/Directory';

const SEX_LABELS = { female: 'Female', male: 'Male', prefer_not_to_say: 'Prefer not to say' };
const PROGRESS_LABELS = { incoming: 'Incoming', ongoing: 'Ongoing', completed: 'Completed' };
const ASSIGNMENT_LABELS = { suggested: 'Not applied yet', waiting: 'Waiting for a specialist', queued: 'Next up' };
const OUTCOME_LABELS = { active: 'Learning now', next_up: 'Next up', refresher: 'Already on their own', peer_helper: 'Already on their own' };
const BAND_LABELS = { beginner: 'Beginner', developing: 'Developing', proficient: 'Proficient', strong: 'Strong' };

function placeOf(row) {
  return formatPlace({ country: row.country || 'Philippines', regionCode: row.region_code, province: row.province, city: row.city, barangay: row.barangay, stateRegion: row.state_region })
    || [row.barangay && `Brgy. ${row.barangay}`, row.city, row.province].filter(Boolean).join(', ');
}

function BeneficiaryDetail({ id, onChat, onSwitched }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  useEffect(() => {
    setData(null);
    axiosClient.get(`/admin/beneficiaries/${id}`)
      .then((response) => setData(response.data.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Unable to load this beneficiary.'));
  }, [id]);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <SkeletonLines lines={8} label="Loading this beneficiary…" />;
  const heading = (
    <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-brand-800">
      {data.full_name}
      {data.status !== 'active' && <StatusBadge status={data.status} />}
    </h2>
  );
  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2">
          {heading}
        </div>
        {/* Their profile as they filled it in; only they can change it. */}
        <dl className="divide-y divide-stone-100 border-t border-stone-100">
          <DetailRow label="Complete name">{data.full_name}</DetailRow>
          <DetailRow label="Email address">{data.email}</DetailRow>
          <DetailRow label="Home address">{[data.street_address, placeOf(data)].filter(Boolean).join(', ')}</DetailRow>
          <DetailRow label="Contact no.">{data.mobile_number}</DetailRow>
          <DetailRow label="Gender">{SEX_LABELS[data.sex]}</DetailRow>
          <DetailRow label="Age">{data.age}</DetailRow>
          <DetailRow label="Highest educational attainment">{educationText({ education: data.education, educationCourse: data.education_course, educationYear: data.education_year })}</DetailRow>
          <DetailRow label="Occupation before joining the program">{data.occupation}</DetailRow>
        </dl>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <MessageButton userId={id} onOpen={onChat} />
        <Link to={`/admin/beneficiaries/${id}/portfolio`} className={panelButtonClass}>
          View learning portfolio
        </Link>
        {data.status !== 'deleted' && <SwitchTypeButton person={{ id, name: data.full_name }} onSwitched={onSwitched} />}
      </div>
      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-accent-600">Learning plan</h3>
        <dl>
          <DetailRow label="Main objective">{data.goal_label}</DetailRow>
          <DetailRow label="Pre-assessment taken">{formatDate(data.skill_check_at)}</DetailRow>
          <DetailRow label="Device / internet">{[data.device_access, data.internet_access].filter(Boolean).join(' · ')}</DetailRow>
          <DetailRow label="Learning modes">{data.learning_modes.join(', ').replace(/_/g, '-')}</DetailRow>
        </dl>
      </section>
      {data.skill_check.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-accent-600">Pre-assessment results</h3>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
            {data.skill_check.map((result) => {
              const asked = result.selfScore !== null;
              return (
                <li key={result.slug} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-800">{result.title}</span>
                    <span className="block text-xs text-slate-500">{[OUTCOME_LABELS[result.outcome], BAND_LABELS[result.band], !asked && 'Not asked: starts from the basics'].filter(Boolean).join(' · ')}</span>
                    <CapabilityBreakdown result={result} />
                  </span>
                  {asked && <span className="shrink-0 text-xs font-semibold text-slate-700">Capability {capabilityOf(result)}%</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-accent-600">Topics ({data.topics.length})</h3>
        {fileError && <p role="alert" className="mb-2 text-sm text-red-600">{fileError}</p>}
        {data.topics.length ? (
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
            {data.topics.map((topic) => (
              <li key={topic.module_id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="block font-medium text-slate-800">{topic.title}</span>
                  <span className="block text-xs text-slate-500">
                    {topic.specialist_name ? `with ${topic.specialist_name}` : ASSIGNMENT_LABELS[topic.assignment_status] || topic.assignment_status}
                  </span>
                  <SetupMatch setup={topic.setup} />
                </div>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="text-xs font-semibold text-slate-600">
                    {topic.progress ? PROGRESS_LABELS[topic.progress] : ASSIGNMENT_LABELS[topic.assignment_status] || ''}
                  </span>
                  {topic.certificate_has_file && (
                    <button
                      type="button"
                      onClick={() => { setFileError(''); openCertificate(topic.certificate_id).catch(() => setFileError('Unable to open that certificate.')); }}
                      className="text-xs font-medium text-brand-600 hover:underline"
                    >
                      View certificate
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">No topics yet.</p>}
      </section>
    </div>
  );
}

// The beneficiary last shown, so coming back (e.g. from their portfolio) shows them again.
let leftOffId = null;

export default function AdminBeneficiaries() {
  const directory = useDirectory('/admin/beneficiaries', { sort: 'newest' });
  const { rows, pagination, loading, error, params, setParam } = directory;
  const [selectedId, setSelectedId] = useState(leftOffId);
  const setSelected = (row) => { leftOffId = row?.id ?? null; setSelectedId(leftOffId); };
  const [chat, setChat] = useState(null);
  const [notice, setNotice] = useState('');
  // As in the mockup, someone is always shown beside the table: the first until a name is clicked.
  const shown = rows.find((row) => row.id === selectedId) || rows[0] || null;

  const columns = [
    // Email, address, topics and the rest are in the profile beside the table.
    {
      key: 'name',
      label: 'Complete name',
      render: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={(event) => { event.stopPropagation(); setSelected(row); }} className="text-left font-bold text-brand-800 hover:underline">{row.full_name}</button>
          {row.status !== 'active' && <StatusBadge status={row.status} />}
          {row.unread_messages > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{row.unread_messages}<span className="sr-only"> unread messages</span></span>}
        </span>
      ),
    },
    { key: 'mobile', label: 'Contact no.', render: (row) => <span className="whitespace-nowrap text-slate-700">{orNotSet(row.mobile_number)}</span> },
    { key: 'sex', label: 'Gender', render: (row) => <span className="whitespace-nowrap text-slate-700">{orNotSet(SEX_LABELS[row.sex])}</span> },
    { key: 'age', label: 'Age', render: (row) => <span className="text-slate-700">{orNotSet(row.age)}</span> },
  ];

  return (
    <AppLayout>
      <AdminHeader title="Beneficiaries" meta="Click a name to see their profile.">
        <SearchBox value={params.q} onChange={(value) => setParam('q', value)} placeholder="Name, email, barangay or city…" label="Search beneficiaries" />
      </AdminHeader>
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
          <DirectoryTable
            columns={columns}
            rows={rows}
            loading={loading}
            error={error}
            onRowClick={(row) => setSelected(row)}
            showView={false}
            selectedKey={shown?.id}
            emptyText={params.q ? `No beneficiary matches “${params.q}”.` : 'No beneficiaries yet.'}
          />
          <Pagination pagination={pagination} onPage={(page) => { setSelected(null); setParam('page', String(page)); }} noun="beneficiaries" />
        </section>
        <aside aria-label="Beneficiary profile" className="rounded-2xl border border-stone-200 bg-white p-5 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
          {shown
            ? <BeneficiaryDetail key={shown.id} id={shown.id} onChat={setChat} onSwitched={(message) => { setSelected(null); setNotice(message); directory.reload(); window.dispatchEvent(new Event('admin-counts-changed')); }} />
            : <p className="text-sm text-slate-500">{loading ? 'Loading…' : params.q ? 'No beneficiary matches your search.' : 'No beneficiary to show yet.'}</p>}
        </aside>
      </div>
      {chat && <DirectChatPanel conversation={chat} subtitle="Beneficiary" onClose={() => { setChat(null); directory.reload(); }} onChanged={() => window.dispatchEvent(new Event('admin-counts-changed'))} />}
    </AppLayout>
  );
}
