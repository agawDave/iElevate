import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppLayout from '../../components/layout/AppLayout';
import { headerPrimaryClass } from '../../components/layout/PageHeader';
import { AdminHeader, HeaderTabs, clearButtonClass, filterInputClass, filterLabelClass } from '../../components/admin/Directory';
import axiosClient from '../../api/axiosClient';
import { WeeklyTrendChart } from '../../components/charts/PipelineCharts';
import { BAND_LABELS, EDUCATION_LABELS, EDUCATION_OPTIONS, SEX_LABELS } from '../../lib/profileLabels';
import { csvDate, downloadCsv } from '../../lib/csv';

// Chart colors from the site's navy / orange / green, plus a light blue and a
// rose for the five-line chart (validated with the dataviz palette checker,
// all pairs; some are below 3:1 contrast on white, so every chart keeps direct
// labels and a table view).
const PARTICIPATION_SERIES = [
  { key: 'users', label: 'Users', color: '#2563A8' },
  { key: 'sessions', label: 'Sessions', color: '#FE8101' },
  { key: 'certificates', label: 'Completed modules', color: '#1E7A4C' },
];
const COMPLETED_SERIES = [
  { key: 'certificates', label: 'Certificates issued', color: '#1E7A4C' },
  { key: 'sessions', label: 'Online sessions', color: '#FE8101' },
  { key: 'faceToFace', label: 'Face-to-face sessions', color: '#2563A8' },
];
const PRESETS = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastmonth', label: 'Last month' },
  { key: '90d', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Custom dates' },
];
const STAGE_LABELS = { incoming: 'Incoming', ongoing: 'Ongoing', completed: 'Completed' };
// Where a beneficiary stands on a topic today, in module order.
const STEP_CARDS = [
  { key: 'waiting', label: 'Waiting for a specialist', note: 'applied, not accepted yet' },
  { key: 'preTest', label: 'Pre-test', note: 'accepted, pre-test not taken' },
  { key: 'materials', label: 'Materials', note: 'pre-test done' },
  { key: 'postTest', label: 'Post-test open', note: 'opened by the specialist' },
  { key: 'certified', label: 'Certified', note: 'topic completed' },
];
// Why a beneficiary and topic need the admin's attention.
function attentionText(row) {
  if (row.reason === 'waiting') return `Waiting ${row.days} days for ${row.specialist || 'a specialist'} to accept`;
  if (row.reason === 'not_marked') return `Post-test taken, not marked as completed by ${row.specialist || 'the specialist'}`;
  return `No activity for ${row.days} days`;
}
// Minutes as hours, to one decimal.
const hours = (minutes) => Math.round(minutes / 6) / 10;
// Barangays with the most active beneficiaries first; "not given" last.
const byReach = ({ all, active }) => Object.keys(all)
  .sort((a, b) => (a === 'not_given') - (b === 'not_given') || (active[b] || 0) - (active[a] || 0) || all[b] - all[a] || a.localeCompare(b));
const TEST_LABELS = { pre: 'Pre-test', post: 'Post-test' };
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// "8 beneficiaries · 3 specialists"
const people = ({ beneficiaries, specialists }) => `${count(beneficiaries, 'beneficiary', 'beneficiaries')} · ${count(specialists, 'specialist')}`;
const percent = (value) => (value === null || value === undefined ? '—' : `${value}%`);

// A learner's topic in the period, in a few words: "Accepted · 3 answers · Pre-test".
function periodText(period) {
  return [
    period.applied && 'Applied',
    period.accepted && 'Accepted',
    period.completed && 'Completed',
    period.answers && `${period.answers} answer${period.answers === 1 ? '' : 's'}`,
    ...period.tests.map((kind) => TEST_LABELS[kind]),
    period.sessions && `${period.sessions} online session${period.sessions === 1 ? '' : 's'}`,
    period.faceToFace && `${period.faceToFace} face-to-face`,
  ].filter(Boolean).join(' · ');
}

const ROLE_LABELS = { beneficiary: 'Beneficiary', specialist: 'Specialist' };

// What someone did in the period, as on the cards: "18 logins · 5 sessions · 1 completed module".
function didText(row) {
  return [
    row.logins && count(row.logins, 'login'),
    row.sessions && count(row.sessions, 'session'),
    row.certificates && (row.role === 'specialist' ? count(row.certificates, 'certificate issued', 'certificates issued') : count(row.certificates, 'completed module')),
  ].filter(Boolean).join(' · ');
}

// A tab's key numbers, in one row of cards.
function Stats({ items }) {
  return (
    <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-stone-200 px-4 py-3 print:border-stone-400">
          <p className="text-xs font-medium text-slate-500">{item.label}</p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{typeof item.value === 'number' ? item.value.toLocaleString() : item.value}</p>
          {item.note && <p className="text-xs text-slate-500">{item.note}</p>}
        </div>
      ))}
    </div>
  );
}
const AGE_ORDER = ['24 and under', '25–34', '35–44', '45 and over', 'Not given'];
// Educational attainment from elementary up; those who haven't said, last.
const EDUCATION_ORDER = [...EDUCATION_OPTIONS.map((option) => option.value), 'not_given'];
const EDUCATION_BREAKDOWN_LABELS = { ...EDUCATION_LABELS, not_given: 'Not filled in yet' };

function iso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function presetRange(key) {
  const today = new Date();
  const day = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  switch (key) {
    case '7d': return { from: iso(day(-6)), to: iso(today) };
    case 'month': return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
    case 'lastmonth': return { from: iso(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: iso(new Date(today.getFullYear(), today.getMonth(), 0)) };
    case '90d': return { from: iso(day(-89)), to: iso(today) };
    case 'year': return { from: iso(new Date(today.getFullYear(), 0, 1)), to: iso(today) };
    default: return { from: iso(day(-29)), to: iso(today) };
  }
}

function longDate(value) {
  return value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }) : '';
}

function shortDate(value) {
  return value ? new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
}

// Printing one part of the report (a tab, or one table): the page's print
// target, the heading for the paper copy, and whether a block is that copy
// (then its tables show every row).
const PrintTarget = createContext({ target: null, print: () => {}, heading: null });
const InPrintCopy = createContext(false);

function PrintButton({ id, children = 'Print' }) {
  const { print } = useContext(PrintTarget);
  return (
    <button type="button" onClick={() => print(id)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-stone-50 print:hidden">
      {children}
    </button>
  );
}

// Renders its children in place, and, while it's the print target, a copy of
// them on their own sheet (with the report heading) that is all that prints.
function Printable({ id, title, children }) {
  const { target, heading } = useContext(PrintTarget);
  return (
    <>
      {children}
      {target === id && createPortal(
        <div className="print-sheet text-slate-900">
          <div className="mb-4">
            <p className="text-xs font-semibold uppercase tracking-wider">iELEVATE · ELEVATE Program, CTU-Tuburan</p>
            <h1 className="text-2xl font-extrabold">{title}</h1>
            <p className="text-sm">{heading}</p>
          </div>
          <InPrintCopy.Provider value>{children}</InPrintCopy.Provider>
        </div>,
        document.body
      )}
    </>
  );
}

// One table or block with its own heading, Print button and optional actions (CSV).
function PrintBlock({ id, title, note, actions, className = 'mt-6', children }) {
  const inCopy = useContext(InPrintCopy);
  return (
    <Printable id={id} title={title}>
      <div className={inCopy ? '' : className}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className={inCopy ? 'sr-only' : 'text-sm font-semibold text-slate-800'}>{title}</h3>
          <div className="flex flex-wrap gap-2 print:hidden">
            {actions}
            <PrintButton id={id} />
          </div>
        </div>
        {note && <p className="mb-2 text-xs text-slate-500">{note}</p>}
        {children}
      </div>
    </Printable>
  );
}

// One tab's section; the hidden ones still print with "Print / Save as PDF",
// and its Print button prints just this tab.
function Section({ id, title, subtitle, actions, hidden, children }) {
  const inCopy = useContext(InPrintCopy);
  return (
    <Printable id={id} title={title}>
      <section className={`${hidden && !inCopy ? 'hidden print:block' : ''} break-inside-avoid-page rounded-2xl border border-stone-200 bg-white p-5 print:mt-6 print:rounded-none print:border-0 print:p-0`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className={inCopy ? 'sr-only' : 'text-lg font-bold text-slate-900'}>{title}</h2>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 print:hidden">
            {actions}
            <PrintButton id={id}>Print this tab</PrintButton>
          </div>
        </div>
        {children}
      </section>
    </Printable>
  );
}

function CsvButton({ onClick, children = 'Download CSV' }) {
  return <button type="button" onClick={onClick} className="rounded-lg border border-brand-600 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">{children}</button>;
}

// A table that shows the first rows, with "Show all". "Print / Save as PDF"
// prints what's shown; printing the table itself prints every row.
function ReportTable({ columns, rows, limit = 15, emptyText = 'Nothing in this period.' }) {
  const [all, setAll] = useState(false);
  const inCopy = useContext(InPrintCopy);
  const shown = all || inCopy ? rows : rows.slice(0, limit);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-slate-500">
              {columns.map((column) => <th key={column.label} className={`px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''}`}>{column.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr key={row.key ?? index} className="border-b border-stone-100 last:border-0">
                {columns.map((column) => (
                  <td key={column.label} className={`px-3 py-2 align-top ${column.align === 'right' ? 'text-right tabular-nums' : ''}`}>{column.render(row)}</td>
                ))}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-slate-500">{emptyText}</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs font-semibold text-brand-600 hover:underline print:hidden">
          {all ? `Show the first ${limit}` : `Show all ${rows.length.toLocaleString()}`}
        </button>
      )}
    </div>
  );
}

function Breakdown({ title, counts, order, labels }) {
  const keys = order || [...new Set([...Object.keys(counts.all), ...Object.keys(counts.active)])];
  const rows = keys.filter((key) => counts.all[key] || counts.active[key]);
  return (
    <div className="rounded-xl border border-stone-200 p-3">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[12px] text-slate-500">
            <th className="py-1 font-medium" />
            <th className="py-1 text-right font-medium">Active</th>
            <th className="py-1 text-right font-medium">All</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((key) => (
            <tr key={key} className="border-t border-stone-100">
              <td className="py-1 text-slate-700">{labels?.[key] || (key === 'not_given' ? 'Not given' : key)}</td>
              <td className="py-1 text-right font-semibold tabular-nums">{counts.active[key] || 0}</td>
              <td className="py-1 text-right tabular-nums text-slate-600">{counts.all[key] || 0}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={3} className="py-2 text-slate-500">No beneficiaries.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// Every beneficiary (rows) against every module (columns), with “Completed”
// where they hold the module's certificate. The name column stays put while
// the modules scroll sideways.
function CompletionTable({ table }) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const rows = words ? table.beneficiaries.filter((row) => row.name.toLowerCase().includes(words)) : table.beneficiaries;
  if (!table.modules.length) return <p className="py-6 text-center text-sm text-slate-500">No modules match the filters.</p>;
  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Find a beneficiary…"
        aria-label="Find a beneficiary"
        className="mb-3 w-full max-w-xs rounded-lg border border-stone-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 print:hidden"
      />
      <div className="max-h-[70vh] overflow-auto rounded-xl border border-stone-200 print:max-h-none print:overflow-visible">
        <table className="min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-20 min-w-[12rem] border-b border-r border-stone-200 bg-stone-50 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Beneficiary</th>
              {table.modules.map((module) => (
                <th key={module.id} scope="col" title={module.phase} className="sticky top-0 z-10 min-w-[8rem] max-w-[11rem] border-b border-stone-200 bg-stone-50 px-3 py-2 text-left align-bottom text-xs font-semibold text-slate-700">
                  {module.title}
                </th>
              ))}
              <th scope="col" className="sticky top-0 z-10 border-b border-l border-stone-200 bg-stone-50 px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const done = table.modules.filter((module) => row.completed[module.id]).length;
              return (
                <tr key={row.id} className="group">
                  <th scope="row" className="sticky left-0 z-10 border-b border-r border-stone-100 bg-white px-3 py-2 text-left font-medium text-slate-900 group-hover:bg-stone-50">{row.name}</th>
                  {table.modules.map((module) => {
                    const issued = row.completed[module.id];
                    return (
                      <td key={module.id} className="border-b border-stone-100 px-3 py-2 group-hover:bg-stone-50">
                        {issued
                          ? <span title={`Certificate issued ${shortDate(issued)}`} className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Completed</span>
                          : <span className="sr-only">Not completed</span>}
                      </td>
                    );
                  })}
                  <td className="border-b border-l border-stone-100 px-3 py-2 text-right tabular-nums text-slate-700 group-hover:bg-stone-50">{done} / {table.modules.length}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={table.modules.length + 2} className="px-3 py-6 text-center text-slate-500">{words ? `No beneficiary matches “${query}”.` : 'No beneficiaries yet.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// The report's tabs; each opens with its own key numbers. Printing prints all of them.
const TABS = [
  { value: '', label: 'Participation' },
  { value: 'progress', label: 'Progress' },
  { value: 'tests', label: 'Pre/Post tests' },
  { value: 'completed', label: 'Completed' },
];
// Old links to tabs that were folded into another one.
const TAB_MOVED = { completion: 'progress' };

// Tracking and reporting: participation, progress, topic tests and completed
// engagements for a period, with filters, charts, tables, CSV downloads and printing.
export default function AdminReports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [printTarget, setPrintTarget] = useState(null); // the one part being printed

  // Printing one part: its copy renders, the page hides on paper (index.css),
  // the print dialog opens, and afterwards everything is back.
  useEffect(() => {
    if (!printTarget) return undefined;
    document.body.classList.add('printing-one');
    const done = () => {
      document.body.classList.remove('printing-one');
      setPrintTarget(null);
    };
    // Some mobile browsers skip 'afterprint'; the print media query ending also means done.
    const printMedia = window.matchMedia?.('print');
    const onMediaChange = (event) => { if (!event.matches) done(); };
    window.addEventListener('afterprint', done, { once: true });
    printMedia?.addEventListener?.('change', onMediaChange);
    const timer = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', done);
      printMedia?.removeEventListener?.('change', onMediaChange);
      document.body.classList.remove('printing-one');
    };
  }, [printTarget]);

  const askedTab = TAB_MOVED[searchParams.get('tab')] || searchParams.get('tab');
  const tab = TABS.some((item) => item.value === askedTab) ? askedTab : '';
  const preset = PRESETS.some((item) => item.key === searchParams.get('range')) ? searchParams.get('range') : '30d';
  const range = preset === 'custom'
    ? { from: searchParams.get('from') || presetRange('30d').from, to: searchParams.get('to') || presetRange('30d').to }
    : presetRange(preset);
  const filters = {
    phase: searchParams.get('phase') || '',
    moduleId: searchParams.get('moduleId') || '',
  };
  const queryKey = JSON.stringify({ ...range, ...filters });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    axiosClient.get('/admin/reports', { params: JSON.parse(queryKey) })
      .then((response) => { if (active) setReport(response.data.data); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || 'Unable to build the report.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [queryKey]);

  function setParams(changes) {
    const next = new URLSearchParams(searchParams);
    Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    setSearchParams(next, { replace: true });
  }

  const options = report?.options || { phases: [], topics: [] };
  const topicChoices = options.topics.filter((topic) => !filters.phase || topic.phase === filters.phase);
  const filterSummary = useMemo(() => [
    filters.phase,
    filters.moduleId && options.topics.find((topic) => String(topic.id) === filters.moduleId)?.title,
  ].filter(Boolean).join(' · '), [filters.phase, filters.moduleId, options.topics]);
  const fileStem = `ielevate-report-${range.from}-to-${range.to}`;

  const select = filterInputClass;
  const labelClass = filterLabelClass;
  const summary = report?.summary;
  const tests = report?.progress.tests;
  const tabCounts = report ? {
    '': summary.activeLearners + summary.activeSpecialists,
    progress: report.progress.learners.length,
    tests: tests.preTaken + tests.postTaken,
    completed: summary.certificates,
  } : {};

  return (
    <AppLayout>
      {/* The navy header doesn't print; the paper copy has its own heading below. */}
      <AdminHeader
        title="Reports"
        meta={`${longDate(range.from)} to ${longDate(range.to)}${filterSummary ? ` · ${filterSummary}` : ''}`}
        tabs={<HeaderTabs label="Report" value={tab} onChange={(value) => setParams({ tab: value })} tabs={TABS.map((item) => ({ ...item, count: tabCounts[item.value] }))} />}
        actions={<button type="button" onClick={() => window.print()} disabled={!report} title="Prints every tab. To print one tab or table, use its Print button." className={headerPrimaryClass}>Print / Save as PDF</button>}
      >
        <label className={labelClass}>
          Period
          <select value={preset} onChange={(event) => setParams({ range: event.target.value === '30d' ? '' : event.target.value, ...(event.target.value === 'custom' ? range : { from: '', to: '' }) })} className={select}>
            {PRESETS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
        </label>
        {preset === 'custom' && (
          <>
            <input type="date" aria-label="From" value={range.from} max={range.to} onChange={(event) => setParams({ from: event.target.value })} className={select} />
            <span className="text-xs text-brand-100">to</span>
            <input type="date" aria-label="To" value={range.to} min={range.from} onChange={(event) => setParams({ to: event.target.value })} className={select} />
          </>
        )}
        <label className={labelClass}>
          Phase
          <select value={filters.phase} onChange={(event) => setParams({ phase: event.target.value, moduleId: '' })} className={select}>
            <option value="">All phases</option>
            {options.phases.map((phase) => <option key={phase} value={phase}>{phase}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          Topic
          <select value={filters.moduleId} onChange={(event) => setParams({ moduleId: event.target.value })} className={`${select} max-w-56`}>
            <option value="">All topics</option>
            {topicChoices.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
          </select>
        </label>
        {(filterSummary || preset !== '30d') && (
          <button type="button" onClick={() => setSearchParams(tab ? { tab } : {}, { replace: true })} className={clearButtonClass}>Reset</button>
        )}
      </AdminHeader>

      {/* Report heading on paper. */}
      <div className="mb-4 hidden print:block">
        <p className="text-xs font-semibold uppercase tracking-wider">iELEVATE · ELEVATE Program, CTU-Tuburan</p>
        <h1 className="text-2xl font-extrabold">Program report: {longDate(range.from)} to {longDate(range.to)}</h1>
        <p className="text-sm">{filterSummary || 'All beneficiaries and topics'} · Generated {new Date().toLocaleString()}</p>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!report && loading && <p className="text-sm text-slate-500">Building the report…</p>}

      {report && (
        <PrintTarget.Provider value={{
          target: printTarget,
          print: setPrintTarget,
          heading: `${longDate(range.from)} to ${longDate(range.to)} · ${filterSummary || 'All beneficiaries and topics'} · Generated ${new Date().toLocaleString()}`,
        }}
        >
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <Section
            id="participation"
            hidden={tab !== ''}
            title="Participation"
            subtitle="How actively beneficiaries and specialists took part in this period."
            actions={(
              <CsvButton onClick={() => downloadCsv(`${fileStem}-participation.csv`, report.participation.people, [
                { label: 'Name', value: (row) => row.name },
                { label: 'Role', value: (row) => ROLE_LABELS[row.role] },
                { label: 'Email', value: (row) => row.email },
                { label: 'Barangay', value: (row) => row.barangay },
                { label: 'City', value: (row) => row.city },
                { label: 'Sex', value: (row) => SEX_LABELS[row.sex] || '' },
                { label: 'Age', value: (row) => row.age },
                { label: 'Main objective', value: (row) => row.goal },
                { label: 'Educational attainment', value: (row) => EDUCATION_LABELS[row.education] || '' },
                { label: 'Logins', value: (row) => row.logins },
                { label: 'Sessions', value: (row) => row.sessions },
                { label: 'Modules completed', value: (row) => row.certificates },
                { label: 'Last active', value: (row) => csvDate(row.lastActiveAt) },
              ])}
              />
            )}
          >
            <Stats items={[
              {
                label: 'Active',
                value: summary.activeLearners + summary.activeSpecialists,
                note: `${people({ beneficiaries: summary.activeLearners, specialists: summary.activeSpecialists })} · ${summary.loggedIn.beneficiaries + summary.loggedIn.specialists} logged in`,
              },
              { label: 'New sign-ups', value: summary.newSignups.beneficiaries + summary.newSignups.specialists, note: people(summary.newSignups) },
              {
                label: 'Sessions',
                value: summary.onlineSessions + summary.faceToFaceHeld,
                note: `${people(summary.inSessions)} · ${summary.onlineSessions} online, ${summary.faceToFaceHeld} face-to-face`,
              },
              {
                label: 'Face-to-face',
                value: `${hours(summary.faceToFace.minutes)} h`,
                note: `${hours(summary.faceToFace.personMinutes)} person-hours · ${summary.faceToFace.expected ? `${summary.faceToFace.came} of ${summary.faceToFace.expected} came` : 'no one expected'}`,
              },
            ]}
            />
            <WeeklyTrendChart
              trend={report.participation.trend.rows}
              series={PARTICIPATION_SERIES}
              unit={report.participation.trend.unit}
              totals={{ users: summary.loggedIn.beneficiaries + summary.loggedIn.specialists, sessions: summary.onlineSessions + summary.faceToFaceHeld, certificates: summary.certificates }}
            />
            <p className="mt-2 text-xs text-slate-500">Users are the beneficiaries and specialists who logged in. Logging in and signing up aren&apos;t tied to a topic, so the topic filter doesn&apos;t change them. Person-hours add up each beneficiary who came to a face-to-face session.</p>
            <div className="mt-6">
              <Breakdown title="Reach per barangay" counts={report.participation.demographics.barangay} order={byReach(report.participation.demographics.barangay)} labels={{ not_given: 'No barangay given' }} />
            </div>
            {['beneficiary', 'specialist'].map((role) => {
              const rows = report.participation.people.filter((row) => row.role === role);
              return (
                <PrintBlock key={role} id={`took-part-${role}`} title={`${role === 'beneficiary' ? 'Beneficiaries' : 'Specialists'} who took part (${rows.length})`}>
                  <ReportTable
                    rows={rows.map((row) => ({ ...row, key: row.id }))}
                    emptyText={`No ${role} took part in this period.`}
                    columns={[
                      { label: 'Name', render: (row) => <><p className="font-medium text-slate-900">{row.name}</p><p className="text-xs text-slate-500">{[row.barangay && `Brgy. ${row.barangay}`, row.city].filter(Boolean).join(', ')}</p></> },
                      // The pre-assessment's main goal is only asked of beneficiaries.
                      role === 'beneficiary' && { label: 'Main objective', render: (row) => <span className="text-slate-600">{row.goal || '—'}</span> },
                      { label: 'What they did', render: (row) => <span className="text-slate-600">{didText(row)}</span> },
                      { label: 'Last active', render: (row) => shortDate(row.lastActiveAt) },
                    ].filter(Boolean)}
                  />
                </PrintBlock>
              );
            })}
            <PrintBlock
              id="all-beneficiaries"
              title={`All beneficiaries (${report.roster.length})`}
              note="Everyone registered as a beneficiary, whatever the period or filters, with their topics as of today."
              actions={(
                <CsvButton onClick={() => downloadCsv(`ielevate-all-beneficiaries-${iso(new Date())}.csv`, report.roster, [
                  { label: 'Name', value: (row) => row.name },
                  { label: 'House no. / street', value: (row) => row.street },
                  { label: 'Barangay', value: (row) => row.barangay },
                  { label: 'City', value: (row) => row.city },
                  { label: 'Sex', value: (row) => SEX_LABELS[row.sex] || '' },
                  { label: 'Age', value: (row) => row.age ?? '' },
                  { label: 'Email', value: (row) => row.email },
                  { label: 'Mobile', value: (row) => row.mobile },
                  { label: 'Highest educational attainment', value: (row) => EDUCATION_LABELS[row.education] || '' },
                  { label: 'Course or strand', value: (row) => row.educationCourse },
                  { label: 'Year graduated or last attended', value: (row) => row.educationYear ?? '' },
                  { label: 'Last school attended', value: (row) => row.school },
                  { label: 'Occupation before joining', value: (row) => row.occupation },
                  { label: 'Main objective', value: (row) => row.goal },
                  { label: 'Topics in progress', value: (row) => row.ongoing },
                  { label: 'Topics completed', value: (row) => row.completed },
                  { label: 'Status', value: (row) => row.status },
                  { label: 'Joined', value: (row) => csvDate(row.joinedAt) },
                  { label: 'Last login', value: (row) => csvDate(row.lastLoginAt) },
                ])}
                />
              )}
            >
              <ReportTable
                rows={report.roster.map((row) => ({ ...row, key: row.id }))}
                emptyText="No beneficiaries yet."
                columns={[
                  {
                    label: 'Name',
                    render: (row) => (
                      <>
                        <p className="font-medium text-slate-900">{row.name}{row.status === 'suspended' && <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Suspended</span>}</p>
                        <p className="text-xs text-slate-500">{[row.barangay && `Brgy. ${row.barangay}`, row.city].filter(Boolean).join(', ') || '—'}</p>
                      </>
                    ),
                  },
                  { label: 'Sex · Age', render: (row) => <span className="whitespace-nowrap text-slate-600">{[SEX_LABELS[row.sex], row.age].filter(Boolean).join(' · ') || '—'}</span> },
                  {
                    label: 'Education',
                    render: (row) => (
                      <>
                        <p className="text-slate-700">{EDUCATION_LABELS[row.education] || '—'}</p>
                        {(row.educationCourse || row.educationYear) && <p className="text-xs text-slate-500">{[row.educationCourse, row.educationYear].filter(Boolean).join(' · ')}</p>}
                      </>
                    ),
                  },
                  { label: 'Contact', render: (row) => <><p className="text-slate-700">{row.mobile || '—'}</p><p className="break-all text-xs text-slate-500">{row.email}</p></> },
                  { label: 'Topics', render: (row) => <span className="whitespace-nowrap text-slate-600">{row.ongoing} in progress · {row.completed} completed</span> },
                  { label: 'Joined', render: (row) => <span className="whitespace-nowrap">{shortDate(row.joinedAt)}</span> },
                ]}
              />
            </PrintBlock>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Breakdown title="Beneficiaries by sex" counts={report.participation.demographics.sex} labels={SEX_LABELS} />
              <Breakdown title="Beneficiaries by age group" counts={report.participation.demographics.age} order={AGE_ORDER} />
              <div className="md:col-span-2">
                <Breakdown title="Beneficiaries by educational attainment" counts={report.participation.demographics.education} order={EDUCATION_ORDER} labels={EDUCATION_BREAKDOWN_LABELS} />
              </div>
              <div className="md:col-span-2">
                <Breakdown title="Beneficiaries by main objective" counts={report.participation.demographics.goal} labels={{ not_given: 'No pre-assessment yet' }} />
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">Entries starting with “Specific objective:” are ones beneficiaries typed themselves. To offer one, add it with Main objectives in Modules, then add its questions.</p>
          </Section>

          <Section
            id="progress"
            hidden={tab !== 'progress'}
            title="Progress"
            subtitle="Where beneficiaries stand on their topics today and who needs attention (any date), then what happened in this period."
            actions={(
              <>
              <CsvButton onClick={() => downloadCsv(`${fileStem}-progress.csv`, report.progress.learners, [
                { label: 'Beneficiary', value: (row) => row.learner },
                { label: 'Topic', value: (row) => row.topic },
                { label: 'Phase', value: (row) => row.phase },
                { label: 'Specialist', value: (row) => row.specialist },
                { label: 'Stage', value: (row) => STAGE_LABELS[row.stage] },
                { label: 'In this period', value: (row) => periodText(row.period) },
                { label: 'Face-to-face hours', value: (row) => row.faceToFaceHours ?? '' },
                { label: 'Module hours', value: (row) => row.moduleHours ?? '' },
                { label: 'Pre-test score', value: (row) => (row.preTest ? `${row.preTest.score}/${row.preTest.total}` : '') },
                { label: 'Post-test score', value: (row) => (row.postTest ? `${row.postTest.score}/${row.postTest.total}` : '') },
                { label: 'Pre-assessment before', value: (row) => BAND_LABELS[row.preBand] || '' },
                { label: 'Pre-assessment after', value: (row) => BAND_LABELS[row.postBand] || '' },
                { label: 'Applied', value: (row) => csvDate(row.appliedAt) },
                { label: 'Accepted', value: (row) => csvDate(row.acceptedAt) },
                { label: 'Completed', value: (row) => csvDate(row.completedAt) },
              ])}
              >
                Progress CSV
              </CsvButton>
              <CsvButton onClick={() => downloadCsv(`ielevate-completion-table-${iso(new Date())}.csv`, report.completionTable.beneficiaries, [
                { label: 'Beneficiary', value: (row) => row.name },
                ...report.completionTable.modules.map((module) => ({ label: module.title, value: (row) => (row.completed[module.id] ? 'Completed' : '') })),
                { label: 'Total completed', value: (row) => report.completionTable.modules.filter((module) => row.completed[module.id]).length },
              ])}
              >
                Completion table CSV
              </CsvButton>
              </>
            )}
          >
            <h3 className="text-sm font-semibold text-slate-800">Where beneficiaries stand today</h3>
            <p className="mb-2 text-xs text-slate-500">Counted per topic: a beneficiary on two topics counts in two cards (or twice in one).</p>
            <Stats items={STEP_CARDS.map((step) => ({ ...step, value: report.progress.steps[step.key] }))} />
            <PrintBlock id="attention" title={`Needs attention (${report.progress.attention.length})`} className="">
              <ReportTable
                rows={report.progress.attention.map((row) => ({ ...row, key: `${row.moduleId}-${row.learnerId}` }))}
                limit={10}
                emptyText="No one needs attention right now."
                columns={[
                  { label: 'Beneficiary', render: (row) => row.learner },
                  { label: 'Topic', render: (row) => row.topic },
                  { label: 'Why', render: (row) => <span className="text-amber-800">{attentionText(row)}</span> },
                ]}
              />
            </PrintBlock>
            <PrintBlock id="completion-per-topic" title="Completion per topic">
            {report.progress.completionByTopic.length ? (
              <ul className="space-y-2">
                {report.progress.completionByTopic.map((row) => (
                  <li key={row.moduleId} className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-sm">
                    <span className="truncate text-slate-800" title={row.title}>{row.title}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                      <span className="block h-full rounded-full bg-emerald-700 print:[print-color-adjust:exact]" style={{ width: `${row.rate}%` }} />
                    </span>
                    <span className="tabular-nums text-slate-600">{row.certified} of {row.accepted} certified · {row.rate}%</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No beneficiary has been accepted on a topic yet.</p>}
            </PrintBlock>
            <PrintBlock
              id="completion-table"
              title="Completion table"
              note="Every beneficiary and the modules they’ve completed (received the certificate), as of today. The period doesn’t change it; the phase and topic filters choose the modules."
            >
              <CompletionTable table={report.completionTable} />
            </PrintBlock>
            <PrintBlock id="each-beneficiary-topic" title="Each beneficiary and topic in this period">
              <ReportTable
                rows={report.progress.learners.map((row) => ({ ...row, key: `${row.moduleId}-${row.learnerId}` }))}
                emptyText="No beneficiary did anything with a topic in this period."
                columns={[
                  { label: 'Beneficiary', render: (row) => row.learner },
                  { label: 'Topic', render: (row) => row.topic },
                  { label: 'Specialist', render: (row) => row.specialist || '—' },
                  { label: 'Stage', render: (row) => STAGE_LABELS[row.stage] },
                  { label: 'In this period', render: (row) => <span className="text-xs text-slate-600">{periodText(row.period)}</span> },
                  { label: 'Face-to-face', align: 'right', render: (row) => (row.faceToFaceHours ? `${row.faceToFaceHours} h` : '—') },
                  { label: 'Topic test', align: 'right', render: (row) => (row.preTest ? `${row.preTest.score}/${row.preTest.total} → ${row.postTest ? `${row.postTest.score}/${row.postTest.total}` : '—'}` : '—') },
                ]}
              />
            </PrintBlock>
          </Section>

          <Section
            id="tests"
            hidden={tab !== 'tests'}
            title="Pre-test and post-test"
            subtitle="Topic tests taken in this period, as % correct. “Took both” compares each post-test with the same beneficiary’s pre-test."
            actions={(
              <CsvButton onClick={() => downloadCsv(`${fileStem}-tests.csv`, tests.attempts, [
                { label: 'Taken', value: (row) => csvDate(row.takenAt) },
                { label: 'Beneficiary', value: (row) => row.learner },
                { label: 'Topic', value: (row) => row.topic },
                { label: 'Test', value: (row) => TEST_LABELS[row.kind] },
                { label: 'Score', value: (row) => row.score },
                { label: 'Out of', value: (row) => row.total },
                { label: '% correct', value: (row) => row.percent },
              ])}
              />
            )}
          >
            <Stats items={[
              { label: 'Pre-tests taken', value: tests.preTaken, note: `average ${percent(tests.preAverage)}${tests.testedOut ? ` · ${tests.testedOut} tested out (perfect score)` : ''}` },
              { label: 'Post-tests taken', value: tests.postTaken, note: `average ${percent(tests.postAverage)}` },
              {
                label: 'Took both: pre → post',
                value: tests.both ? `${percent(tests.bothPreAverage)} → ${percent(tests.bothPostAverage)}` : '—',
                note: tests.both
                  ? `${count(tests.both, 'beneficiary', 'beneficiaries')} · ${tests.bothPostAverage - tests.bothPreAverage >= 0 ? '+' : ''}${tests.bothPostAverage - tests.bothPreAverage} points`
                  : 'No post-tests in this period',
              },
              { label: 'Improved', value: tests.comparable ? `${tests.improved} of ${tests.comparable}` : '—', note: 'scored higher on the post-test; tested-out beneficiaries not counted' },
            ]}
            />
            <PrintBlock id="tests-by-topic" title="Tests by topic" className="">
              <ReportTable
                rows={tests.byTopic.map((row) => ({ ...row, key: row.moduleId }))}
                emptyText="No topic tests were taken in this period."
                columns={[
                  { label: 'Topic', render: (row) => <><p className="text-slate-900">{row.title}</p><p className="text-xs text-slate-500">{row.phase}</p></> },
                  { label: 'Pre-tests', align: 'right', render: (row) => <>{row.preTaken}{row.testedOut > 0 && <span className="block text-xs text-slate-500">{row.testedOut} tested out</span>}</> },
                  { label: 'Avg pre-test', align: 'right', render: (row) => percent(row.preAverage) },
                  { label: 'Post-tests', align: 'right', render: (row) => row.postTaken },
                  { label: 'Avg post-test', align: 'right', render: (row) => percent(row.postAverage) },
                  { label: 'Took both: pre → post', align: 'right', render: (row) => (row.both ? <><span className="font-semibold">{percent(row.bothPreAverage)} → {percent(row.bothPostAverage)}</span><span className="block text-xs text-slate-500">{row.both} took both · {row.improved} improved</span></> : '—') },
                ]}
              />
            </PrintBlock>
          </Section>

          <Section
            id="completed"
            hidden={tab !== 'completed'}
            title="Completed engagements"
            subtitle="Finished work in this period."
            actions={(
              <>
                <CsvButton onClick={() => downloadCsv(`${fileStem}-certificates.csv`, report.completed.certificates, [
                  { label: 'Issued', value: (row) => csvDate(row.issuedAt) },
                  { label: 'Beneficiary', value: (row) => row.learner },
                  { label: 'Topic', value: (row) => row.topic },
                  { label: 'Specialist', value: (row) => row.specialist },
                  { label: 'Days from acceptance', value: (row) => row.daysToComplete },
                ])}
                >
                  Certificates CSV
                </CsvButton>
                <CsvButton onClick={() => downloadCsv(`${fileStem}-specialists.csv`, report.completed.bySpecialist, [
                  { label: 'Specialist', value: (row) => row.name },
                  { label: 'Learners accepted', value: (row) => row.accepted },
                  { label: 'Certificates issued', value: (row) => row.certificates },
                  { label: 'Online sessions', value: (row) => row.sessions },
                  { label: 'Face-to-face sessions held', value: (row) => row.faceToFace },
                  { label: 'Average days to complete', value: (row) => row.averageDays },
                ])}
                >
                  Specialists CSV
                </CsvButton>
              </>
            )}
          >
            <Stats items={[
              { label: 'Completed modules', value: summary.certificates, note: 'certificates issued' },
              { label: 'Module answers', value: summary.activitiesAnswered, note: 'tries again included' },
              { label: 'Online sessions', value: summary.onlineSessions },
              { label: 'Face-to-face held', value: summary.faceToFaceHeld, note: count(summary.faceToFaceAttendance, 'attendee') },
            ]}
            />
            <WeeklyTrendChart
              trend={report.completed.trend.rows}
              series={COMPLETED_SERIES}
              unit={report.completed.trend.unit}
              totals={{ certificates: summary.certificates, sessions: summary.onlineSessions, faceToFace: summary.faceToFaceHeld }}
            />
            <PrintBlock id="completed-by-topic" title="Completed by topic">
              <ReportTable
                rows={report.completed.byTopic.map((row) => ({ ...row, key: row.moduleId }))}
                columns={[
                  { label: 'Topic', render: (row) => row.title },
                  { label: 'Completed', align: 'right', render: (row) => row.certificates },
                  { label: 'Answers', align: 'right', render: (row) => row.answers },
                  { label: 'Online sessions', align: 'right', render: (row) => row.sessions },
                  { label: 'Face-to-face', align: 'right', render: (row) => row.faceToFace },
                  { label: 'Avg days', align: 'right', render: (row) => (row.averageDays === null ? '—' : row.averageDays) },
                ]}
              />
            </PrintBlock>
            <PrintBlock id="completed-by-specialist" title="Completed by specialist">
              <ReportTable
                rows={report.completed.bySpecialist.map((row) => ({ ...row, key: row.id }))}
                columns={[
                  { label: 'Specialist', render: (row) => row.name },
                  { label: 'Accepted', align: 'right', render: (row) => row.accepted },
                  { label: 'Certificates', align: 'right', render: (row) => row.certificates },
                  { label: 'Online sessions', align: 'right', render: (row) => row.sessions },
                  { label: 'Face-to-face', align: 'right', render: (row) => row.faceToFace },
                  { label: 'Avg days', align: 'right', render: (row) => (row.averageDays === null ? '—' : row.averageDays) },
                ]}
              />
            </PrintBlock>
            <PrintBlock id="certificates-issued" title="Certificates issued">
              <ReportTable
                rows={report.completed.certificates.map((row, index) => ({ ...row, key: index }))}
                columns={[
                  { label: 'Issued', render: (row) => <span className="whitespace-nowrap">{shortDate(row.issuedAt)}</span> },
                  { label: 'Beneficiary', render: (row) => row.learner },
                  { label: 'Topic', render: (row) => row.topic },
                  { label: 'Specialist', render: (row) => row.specialist || '—' },
                  { label: 'Days from acceptance', align: 'right', render: (row) => (row.daysToComplete === null ? '—' : row.daysToComplete) },
                ]}
              />
            </PrintBlock>
            <p className="mt-3 text-xs text-slate-500">“Avg days” is the average time from the specialist accepting the beneficiary to issuing the certificate. An online session is one module opened, pre-test, activity answer or post-test; face-to-face sessions are booked one-on-one or posted by a specialist for anyone who needs the topic.</p>
          </Section>

        </div>
        </PrintTarget.Provider>
      )}
    </AppLayout>
  );
}
