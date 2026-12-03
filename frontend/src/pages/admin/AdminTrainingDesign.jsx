import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { adminModuleBuilderPath } from '../../lib/moduleStatus';
import { AdminHeader, SearchBox } from '../../components/admin/Directory';
import ModulesTabs from '../../components/admin/ModulesTabs';
import { headerButtonClass, headerPrimaryClass } from '../../components/layout/PageHeader';
import { SkeletonLines } from '../../components/ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContext';

// Training design: the project leader manages the ELEVATE phases (each with the
// year it was created) and the modules made for each phase. Every visible module
// is offered: beneficiaries are matched for it, and specialists can pick it and
// make their own module for it. Each module has its pre-assessment criteria and
// the main objectives ("goals" in the code) it's asked under.

// What each answer means, [never, with help, on my own]: none written yet.
const NO_CRITERIA = ['', '', ''];
const EMPTY_MODULE = { title: '', hours: 8, description: '', competencies: '', topics: '', goals: [], needs: [], usesComputer: false, foundation: false, note: '' };
const MAX_CRITERIA = 10;
// How much a criterion counts toward the module's capability (weighted average).
const WEIGHTS = [
  { value: 1, label: '1 · Normal' },
  { value: 2, label: '2' },
  { value: 3, label: '3 · Important' },
  { value: 4, label: '4' },
  { value: 5, label: '5 · Most important' },
];
const ANSWERS = ['Never', 'With help', 'On my own'];
const CRITERIA_HINTS = ['e.g. Haven’t opened Canva yet', 'e.g. Can edit a template if someone shows me', 'e.g. Can make one from a blank page and download it'];

// What each answer to a pre-assessment criterion means. Beneficiaries see these
// under Never / With help / On my own, so they rate themselves the same way.
function CriteriaInputs({ value, onChange, idPrefix }) {
  const criteria = value || NO_CRITERIA;
  return (
    <details className="mt-2" open={criteria.some(Boolean)}>
      <summary className="cursor-pointer text-xs font-semibold text-brand-600">What each answer means <span className="font-normal text-slate-500">(optional, shown to beneficiaries)</span></summary>
      <div className="mt-1.5 space-y-1.5">
        {ANSWERS.map((answer, index) => (
          <label key={answer} htmlFor={`${idPrefix}-${index}`} className="grid grid-cols-[6rem_1fr] items-center gap-2 text-xs font-semibold text-slate-600">
            {answer}
            <input
              id={`${idPrefix}-${index}`}
              value={criteria[index]}
              onChange={(event) => onChange(criteria.map((item, i) => (i === index ? event.target.value : item)))}
              maxLength={150}
              placeholder={CRITERIA_HINTS[index]}
              className={`${input.replace('mt-1 ', '')} font-normal`}
            />
          </label>
        ))}
      </div>
    </details>
  );
}
const input = 'mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The edit form beside the list of phases or modules.
function EditorCard({ title, actions, children }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold text-brand-800">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

// Add or edit a module: its details, and how it appears in the pre-assessment.
function ModulePanel({ module, phaseNumber, phases, allModules, goals, onClose, onSaved }) {
  const confirm = useConfirm();
  const [form, setForm] = useState(() => ({
    ...EMPTY_MODULE,
    phase: phaseNumber,
    ...(module || {}),
    criteria: (module?.criteria?.length ? module.criteria : [{}]).map((item, index) => ({
      key: index, prompt: item.prompt || '', weight: item.weight || 1, criteria: item.criteria || NO_CRITERIA,
    })),
    // Edited one per line.
    competencies: (module?.competencies || []).join('\n'),
    topics: (module?.topics || []).join('\n'),
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('details');
  const others = allModules.filter((other) => other.id !== module?.id && !other.hidden);
  const objectives = goals.filter((goal) => goal.startPhase === null);
  const update = (changes) => setForm((previous) => ({ ...previous, ...changes }));
  const toggleIn = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const setCriterion = (key, changes) => setForm((previous) => ({ ...previous, criteria: previous.criteria.map((row) => (row.key === key ? { ...row, ...changes } : row)) }));
  const moveCriterion = (index, direction) => setForm((previous) => {
    const criteria = [...previous.criteria];
    [criteria[index], criteria[index + direction]] = [criteria[index + direction], criteria[index]];
    return { ...previous, criteria };
  });
  const totalWeight = form.criteria.reduce((sum, row) => sum + (Number(row.weight) || 1), 0);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = {
      title: form.title, phase: Number(form.phase), hours: Number(form.hours), description: form.description,
      competencies: form.competencies, topics: form.topics, goals: form.goals,
      criteria: form.criteria.map((row) => ({ prompt: row.prompt, weight: Number(row.weight) || 1, criteria: row.criteria })),
      needs: form.needs, usesComputer: form.usesComputer, foundation: form.foundation, note: form.note,
    };
    try {
      const response = module
        ? await axiosClient.put(`/admin/training-design/modules/${module.id}`, body)
        : await axiosClient.post('/admin/training-design/modules', body);
      // Keep it selected, in the phase it was saved to.
      onSaved(response.data.message, { id: module?.id || response.data.data?.id, phase: Number(form.phase) });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the module.');
    } finally {
      setSaving(false); // the form stays open after saving
    }
  }

  async function hideOrRemove() {
    if (!module) return;
    setError('');
    try {
      if (module.hidden) {
        const response = await axiosClient.patch(`/admin/training-design/modules/${module.id}`, { hidden: false });
        return onSaved(response.data.message);
      }
      if (module.inUse) {
        if (!await confirm({ title: `Hide “${module.title}”?`, message: 'Beneficiaries won’t be asked about it or matched for it any more, and specialists can’t pick it. Anyone already learning it keeps their specialist, progress and certificate.', confirmLabel: 'Hide module', danger: true })) return;
        const response = await axiosClient.patch(`/admin/training-design/modules/${module.id}`, { hidden: true });
        return onSaved(response.data.message);
      }
      if (!await confirm({ title: `Delete “${module.title}”?`, message: 'No one is using it, so nothing else is lost.', confirmLabel: 'Delete module', danger: true })) return;
      const response = await axiosClient.delete(`/admin/training-design/modules/${module.id}`);
      return onSaved(response.data.message);
    } catch (requestError) {
      return setError(requestError.response?.data?.message || 'Could not change the module.');
    }
  }

  return (
    <EditorCard title={module ? `Edit module · ${module.title}` : `Add a module · Phase ${phaseNumber}`}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex flex-wrap gap-1.5 border-b border-stone-100 pb-2.5">
        <div role="tablist" aria-label="Module parts" className="flex flex-wrap gap-1.5">
          {[['details', 'Details'], ['criteria', 'Pre-assessment criteria']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`rounded-lg px-3.5 py-2 text-sm font-bold ${tab === value ? 'bg-brand-600 text-white' : 'bg-stone-100 text-slate-700 hover:bg-stone-200'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* Opens the module's materials and pre/post-test (another page), so it's a link, not a tab. */}
        {module && !module.hidden && (
          <Link to={adminModuleBuilderPath(module.id)} title="Build the materials and pre/post-test for a specialist" className="rounded-lg bg-stone-100 px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-stone-200">Content →</Link>
        )}
        </div>
        <div role="tabpanel" hidden={tab !== 'details'} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">
          Module title
          <input value={form.title} onChange={(event) => update({ title: event.target.value })} maxLength={190} placeholder="e.g. Canva for Small Businesses" className={input} />
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <label className="block text-sm font-medium text-slate-700">
            Phase
            <select value={form.phase} onChange={(event) => update({ phase: Number(event.target.value) })} className={input}>
              {phases.map((phase) => <option key={phase.number} value={phase.number}>Phase {phase.number} · {phase.name}{phase.year ? ` (${phase.year})` : ''}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Hours
            <input type="number" min="1" max="200" value={form.hours} onChange={(event) => update({ hours: event.target.value })} className={input} />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Description <span className="font-normal text-slate-500">(optional)</span>
          <textarea value={form.description} onChange={(event) => update({ description: event.target.value })} rows={2} maxLength={500} placeholder="What learners do in this module" className={input} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Competencies <span className="font-normal text-slate-500">(one per line)</span>
            <textarea value={form.competencies} onChange={(event) => update({ competencies: event.target.value })} rows={4} placeholder={'e.g. Designs a simple poster\nChooses readable fonts and colours'} className={input} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Topics <span className="font-normal text-slate-500">(one per line)</span>
            <textarea value={form.topics} onChange={(event) => update({ topics: event.target.value })} rows={4} placeholder={'e.g. The Canva workspace\nTemplates and brand kits'} className={input} />
          </label>
        </div>
        <p className="-mt-2 text-xs text-slate-500">
          The pre-assessment test (multiple choice) and the materials are added with the module&apos;s <span className="font-semibold">Content</span> button, or by each specialist in their own module.
        </p>
        </div>

        <section role="tabpanel" hidden={tab !== 'criteria'} className="space-y-3">
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Asked under these main objectives</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {objectives.map((goal) => {
                const on = form.goals.includes(goal.value);
                return (
                  <button key={goal.value} type="button" aria-pressed={on} onClick={() => update({ goals: toggleIn(form.goals, goal.value) })} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-slate-600 hover:bg-stone-50'}`}>
                    {goal.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-slate-500">&ldquo;{goals.find((goal) => goal.startPhase !== null)?.label || 'Not sure yet'}&rdquo; asks about every module of its phase.</p>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Criteria</legend>
            <p className="text-xs text-slate-500">
              What someone who knows this module can do, one skill each. Beneficiaries rate every criterion Never, With help or On my own.
              The module&apos;s capability is their weighted average: only 100% (every criterion &ldquo;On my own&rdquo;) means they skip it.
            </p>
            <ol className="mt-2 space-y-2">
              {form.criteria.map((row, index) => (
                <li key={row.key} className="rounded-xl border border-stone-200 bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Criterion {index + 1}</span>
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => moveCriterion(index, -1)} disabled={index === 0} aria-label={`Move criterion ${index + 1} up`} className="px-1.5 text-xs text-slate-400 hover:text-brand-600 disabled:opacity-30">▲</button>
                      <button type="button" onClick={() => moveCriterion(index, 1)} disabled={index === form.criteria.length - 1} aria-label={`Move criterion ${index + 1} down`} className="px-1.5 text-xs text-slate-400 hover:text-brand-600 disabled:opacity-30">▼</button>
                      {form.criteria.length > 1 && <button type="button" onClick={() => update({ criteria: form.criteria.filter((item) => item.key !== row.key) })} className="ml-1 text-xs font-semibold text-red-600 hover:underline">Remove</button>}
                    </span>
                  </div>
                  <input value={row.prompt} onChange={(event) => setCriterion(row.key, { prompt: event.target.value })} maxLength={200} placeholder="e.g. Make a chart from a table in Google Sheets" aria-label={`Criterion ${index + 1}`} className={input} />
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      Weight
                      <select value={row.weight} onChange={(event) => setCriterion(row.key, { weight: Number(event.target.value) })} className="rounded-lg border border-stone-300 px-2 py-1 text-xs">
                        {WEIGHTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    {form.criteria.length > 1 && <span className="text-xs text-slate-500">{Math.round(((Number(row.weight) || 1) / totalWeight) * 100)}% of the capability</span>}
                  </div>
                  <CriteriaInputs value={row.criteria} onChange={(criteria) => setCriterion(row.key, { criteria })} idPrefix={`criteria-${row.key}`} />
                </li>
              ))}
            </ol>
            {form.criteria.length < MAX_CRITERIA && (
              <button type="button" onClick={() => update({ criteria: [...form.criteria, { key: `new-${Date.now()}`, prompt: '', weight: 1, criteria: NO_CRITERIA }] })} className="mt-2 rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                + Add a criterion
              </button>
            )}
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Needs first <span className="font-normal text-slate-500">(optional)</span></legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {others.map((other) => {
                const on = form.needs.includes(other.id);
                return (
                  <button key={other.id} type="button" aria-pressed={on} onClick={() => update({ needs: toggleIn(form.needs, other.id) })} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-slate-600 hover:bg-stone-50'}`}>
                    <span className="opacity-70">P{other.phase} · </span>{other.title}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-brand-600">More options</summary>
            <div className="mt-3 space-y-3">
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.usesComputer} onChange={(event) => update({ usesComputer: event.target.checked })} className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600" />
                <span>Uses a computer</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.foundation} onChange={(event) => update({ foundation: event.target.checked })} className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600" />
                <span>Recommend it even when rated “On my own”</span>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Note for beneficiaries <span className="font-normal text-slate-500">(optional)</span>
                <input value={form.note} onChange={(event) => update({ note: event.target.value })} maxLength={255} placeholder="e.g. Your specialist will confirm your level in a short spoken check." className={input} />
              </label>
            </div>
          </details>
        </section>

        {module && <p className="text-xs text-slate-500">{module.learners ? `${plural(module.learners, 'beneficiary', 'beneficiaries')} learning it` : 'No one is learning it yet'} · {module.criteria.length ? plural(module.criteria.length, 'criterion', 'criteria') : 'no criteria yet, so it isn’t asked in the pre-assessment'}</p>}
        {module?.learners > 0 && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {plural(module.learners, 'beneficiary is', 'beneficiaries are')} learning this module. Changes apply to everyone; hiding it keeps their progress and certificates.
          </p>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="submit" disabled={saving} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">{saving ? 'Saving…' : module ? 'Save changes' : 'Add module'}</button>
          <button type="button" onClick={onClose} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>
          {module && (
            <button type="button" onClick={hideOrRemove} className={`ml-auto text-sm font-semibold ${module.hidden ? 'text-brand-600' : 'text-red-600'} hover:underline`}>
              {module.hidden ? 'Show this module again' : module.inUse ? 'Hide this module' : 'Delete this module'}
            </button>
          )}
        </div>
      </form>
    </EditorCard>
  );
}

// Add a phase (it gets the next number) or edit one: title, hours, inclusive
// period, main objective, specific objectives and its specialists. Ongoing or
// completed is set on the Project status tab (the form sends it back unchanged).
function PhaseForm({ phase, nextNumber, specialists = [], onClose, onSaved, onDelete }) {
  const thisYear = new Date().getFullYear();
  const [form, setForm] = useState(() => ({
    name: phase?.name || '',
    status: phase?.status || 'ongoing',
    hours: phase?.hours ?? '',
    periodStart: phase ? (phase.periodStart || '') : `${thisYear}-01`,
    periodEnd: phase ? (phase.periodEnd || '') : `${thisYear}-12`,
    specialistIds: phase?.specialistIds || [],
  }));
  const [specialistQuery, setSpecialistQuery] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const number = phase ? phase.number : nextNumber;
  const update = (changes) => setForm((previous) => ({ ...previous, ...changes }));
  const moduleHours = (phase?.modules || []).filter((module) => !module.hidden).reduce((sum, module) => sum + module.hours, 0);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = {
      ...form,
      hours: form.hours === '' ? null : Number(form.hours),
    };
    try {
      const response = phase
        ? await axiosClient.patch(`/admin/training-design/phases/${phase.number}`, body)
        : await axiosClient.post('/admin/training-design/phases', body);
      onSaved(response.data.message, phase ? phase.number : response.data.data.number);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the phase.');
    } finally {
      setSaving(false); // the form stays open after saving
    }
  }

  return (
    <EditorCard title={phase ? `Edit Phase ${number}` : `Add Phase ${number}`}>
      <form onSubmit={save} className="space-y-4">
        {!phase && <p className="text-sm text-slate-500">A new phase of ELEVATE. Add its modules next, and specialists can pick them and make their own module for each.</p>}
        <label className="block text-sm font-medium text-slate-700">
          Title
          <input value={form.name} onChange={(event) => update({ name: event.target.value })} maxLength={120} placeholder="e.g. E-commerce and Online Selling" className={input} autoFocus={!phase} />
        </label>
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
          <label className="block text-sm font-medium text-slate-700">
            No. of hours
            <input type="number" min="1" max="5000" value={form.hours} onChange={(event) => update({ hours: event.target.value })} placeholder={moduleHours ? String(moduleHours) : 'e.g. 120'} className={input} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Inclusive period: from
            <input type="month" min="2000-01" max="2100-12" value={form.periodStart} onChange={(event) => update({ periodStart: event.target.value })} className={input} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            to
            <input type="month" min={form.periodStart || '2000-01'} max="2100-12" value={form.periodEnd} onChange={(event) => update({ periodEnd: event.target.value })} className={input} />
          </label>
        </div>
        {phase && <p className="-mt-2 text-xs text-slate-500">Its visible modules add up to {plural(moduleHours, 'hour', 'hours')}.</p>}
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Assign specialists</legend>
          <p className="text-xs text-slate-500">
            {form.specialistIds.length
              ? `Only these ${plural(form.specialistIds.length, 'specialist', 'specialists')} can pick this phase's modules and be matched with its beneficiaries.`
              : 'No one assigned: every specialist can pick this phase’s modules. Assign some to keep the phase to them.'}
          </p>
          {form.specialistIds.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {form.specialistIds.map((id) => {
                const name = specialists.find((person) => person.id === id)?.name || 'Former specialist';
                return (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1 text-sm font-semibold text-brand-700">
                    {name}
                    <button type="button" onClick={() => update({ specialistIds: form.specialistIds.filter((other) => other !== id) })} aria-label={`Remove ${name}`} className="rounded-full px-1.5 text-base leading-none hover:bg-brand-100">×</button>
                  </span>
                );
              })}
            </div>
          )}
          <input value={specialistQuery} onChange={(event) => setSpecialistQuery(event.target.value)} placeholder="Find a specialist…" aria-label="Find a specialist" className={input} />
          <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-stone-200">
            {!specialists.length && <li className="px-3 py-2 text-sm text-slate-500">No active specialists yet.</li>}
            {specialists
              .filter((person) => !form.specialistIds.includes(person.id) && `${person.name} ${person.email}`.toLowerCase().includes(specialistQuery.toLowerCase()))
              .map((person) => (
                <li key={person.id} className="border-t border-stone-100 first:border-t-0">
                  <button type="button" onClick={() => { update({ specialistIds: [...form.specialistIds, person.id] }); setSpecialistQuery(''); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50">
                    <span className="font-semibold text-brand-600">+</span>
                    <span className="min-w-0 truncate"><span className="font-medium text-slate-800">{person.name}</span> <span className="text-xs text-slate-500">{person.email}</span></span>
                  </button>
                </li>
              ))}
          </ul>
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-4">
          <button type="submit" disabled={saving} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">{saving ? 'Saving…' : phase ? 'Save phase' : `Add Phase ${number}`}</button>
          <button type="button" onClick={onClose} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>
          {/* Only an empty phase can be deleted. */}
          {phase && !phase.modules.length && <button type="button" onClick={onDelete} className="ml-auto text-sm font-semibold text-red-600 hover:underline">Delete this phase</button>}
        </div>
      </form>
    </EditorCard>
  );
}

const MONTH = new Intl.DateTimeFormat('en', { month: 'short' });
// Project status: every phase with an Ongoing / Completed switch. Only ongoing
// phases (and their modules) are shown to beneficiaries and specialists.
function ProjectStatus({ phases, onSaved, onError }) {
  const [saving, setSaving] = useState(null);
  async function setStatus(phase, status) {
    if (phase.status === status || saving) return;
    setSaving(phase.number);
    // The phase's own details go back unchanged; leaving out specialistIds keeps its specialists.
    const { number, name, hours, periodStart, periodEnd } = phase;
    try {
      const response = await axiosClient.patch(`/admin/training-design/phases/${number}`, { name, status, hours, periodStart, periodEnd });
      await onSaved(response.data.message);
    } catch (requestError) {
      onError(requestError.response?.data?.message || 'Could not change the status.');
    }
    setSaving(null);
  }
  const cell = 'px-5 py-3';
  return (
    <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
            <th className={`${cell} font-semibold`}>Phase</th>
            <th className={`${cell} font-semibold`}>Inclusive period</th>
            <th className={`${cell} font-semibold`}>Modules</th>
            <th className={`${cell} font-semibold`}>Status</th>
            <th className={`${cell} font-semibold`}>Users see it</th>
          </tr>
        </thead>
        <tbody>
          {phases.map((phase) => {
            const ongoing = phase.status !== 'completed';
            const button = (value, label, on) => (
              <button
                type="button"
                onClick={() => setStatus(phase, value)}
                disabled={saving !== null}
                aria-pressed={value === 'ongoing' ? ongoing : !ongoing}
                className={`px-3.5 py-2 text-xs font-bold disabled:cursor-wait ${on}`}
              >
                {label}
              </button>
            );
            return (
              <tr key={phase.number} className="border-t border-stone-100">
                <td className={`${cell} font-bold text-brand-800`}>Phase {phase.number} · {phase.name}</td>
                <td className={`${cell} text-slate-600`}>{periodText(phase.periodStart, phase.periodEnd) || phase.year || 'Period not set'}</td>
                <td className={`${cell} text-slate-600`}>{plural(phase.modules.filter((module) => !module.hidden).length, 'module', 'modules')}</td>
                <td className={cell}>
                  <div role="group" aria-label={`Phase ${phase.number} status`} className="inline-flex overflow-hidden rounded-lg border border-stone-300">
                    {button('ongoing', 'Ongoing', ongoing ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 hover:bg-stone-50')}
                    {button('completed', 'Completed', ongoing ? 'border-l border-stone-300 bg-white text-slate-600 hover:bg-stone-50' : 'border-l border-stone-300 bg-slate-600 text-white')}
                  </div>
                </td>
                <td className={`${cell} font-semibold ${ongoing ? 'text-emerald-700' : 'text-slate-500'}`}>{saving === phase.number ? 'Saving…' : ongoing ? 'Yes' : 'No, hidden'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// '2027-01' to '2027-12' -> "Jan–Dec 2027"; across years -> "Jun 2026–May 2027".
function periodText(start, end) {
  if (!start || !end) return '';
  const toDate = (value) => new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, 1);
  const [a, b] = [toDate(start), toDate(end)];
  if (a.getFullYear() === b.getFullYear()) {
    return start === end ? `${MONTH.format(a)} ${a.getFullYear()}` : `${MONTH.format(a)}–${MONTH.format(b)} ${a.getFullYear()}`;
  }
  return `${MONTH.format(a)} ${a.getFullYear()}–${MONTH.format(b)} ${b.getFullYear()}`;
}

// The answers to "What is your main objective in joining ELEVATE?" in the
// pre-assessment: rename, add or remove them, then save them together. Which
// modules each one asks about is ticked on the modules.
function GoalsDialog({ goals, phases, onClose, onSaved }) {
  const [rows, setRows] = useState(() => goals.map((goal) => ({ ...goal, key: goal.value })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const visible = phases.flatMap((phase) => phase.modules).filter((module) => !module.hidden);
  const modulesFor = (value) => visible.filter((module) => module.goals.includes(value)).length;

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setLabel = (key, label) => setRows((current) => current.map((row) => (row.key === key ? { ...row, label } : row)));
  // New goals go before “Not sure yet” (it has a start phase), which stays last.
  const addRow = () => setRows((current) => [
    ...current.filter((row) => row.startPhase === null),
    { key: `new-${Date.now()}`, value: null, label: '', startPhase: null },
    ...current.filter((row) => row.startPhase !== null),
  ]);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await axiosClient.put('/admin/training-design/goals', { goals: rows.map(({ value, label, startPhase }) => ({ value, label, startPhase })) });
      onSaved(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the main objectives.');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" role="dialog" aria-modal="true" aria-labelledby="goals-dialog-title">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={onClose} className="fade-enter absolute inset-0 cursor-default bg-slate-900/40" />
      <form onSubmit={save} className="pop-enter relative flex max-h-[90vh] w-full max-w-lg flex-col gap-4 rounded-2xl bg-white p-6 shadow-xl">
        <div>
          <h2 id="goals-dialog-title" className="text-lg font-bold text-slate-900">Main objectives</h2>
          <p className="text-sm text-slate-500">The answers to &ldquo;What is your main objective in joining ELEVATE?&rdquo; in the pre-assessment. Beneficiaries are asked the criteria of every module ticked for the objective they choose.</p>
        </div>
        <ol className="space-y-2 overflow-y-auto">
          {rows.map((row, index) => {
            const saved = goals.find((goal) => goal.value === row.value);
            return (
              <li key={row.key} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-slate-400">{index + 1}</span>
                <input value={row.label} onChange={(event) => setLabel(row.key, event.target.value)} maxLength={150} aria-label={`Main objective ${index + 1}`} placeholder="e.g. Get a government job" className={input.replace('mt-1 ', '')} autoFocus={!row.value} />
                {row.startPhase !== null
                  ? (
                    <select value={row.startPhase} onChange={(event) => setRows((current) => current.map((item) => (item.key === row.key ? { ...item, startPhase: Number(event.target.value) } : item)))} aria-label={`What “${row.label || `main objective ${index + 1}`}” is asked about`} className="w-44 shrink-0 rounded-lg border border-stone-300 px-2 py-2 text-xs text-slate-700">
                      {phases.map((phase) => <option key={phase.number} value={phase.number}>From Phase {phase.number}</option>)}
                      <option value={0}>All phases</option>
                    </select>
                  )
                  : (
                    <span className="flex w-44 shrink-0 items-center gap-3">
                      <span className="text-xs text-slate-500">{saved ? plural(modulesFor(saved.value), 'module', 'modules') : 'New'}</span>
                      <button type="button" onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))} aria-label={`Remove main objective ${index + 1}`} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>
                    </span>
                  )}
              </li>
            );
          })}
        </ol>
        <button type="button" onClick={addRow} className="self-start rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">+ Add a main objective</button>
        <p className="text-xs text-slate-500">
          After adding a main objective, save, then tick it on the modules it asks about (Edit on each module); it&apos;s offered once a module has it. A main objective can be removed only when no beneficiary chose it; you can always rename it.
          The last one is for beneficiaries without a main objective yet (they can also type a specific objective): choose the phase it starts from, or All phases. It asks the criteria of every module in that phase, and they move on to the next phase once they finish one.
        </p>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-stone-50">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">{saving ? 'Saving…' : 'Save main objectives'}</button>
        </div>
      </form>
    </div>
  );
}

// A phase or module in the list beside the form; the selected one has a dark border.
function ListCard({ selected, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      className={`w-full rounded-xl border bg-white px-3.5 py-3 text-left ${selected ? 'border-brand-600 ring-1 ring-brand-600' : 'border-stone-200 hover:border-stone-300'}`}
    >
      {children}
    </button>
  );
}

// The phase and module the admin last picked, so coming back (e.g. from a
// module's Content) shows them again. Kept while the app is open.
const leftOff = { phasePick: null, modulePick: { phase: null, id: null } };

// Admin → Modules: the Phases, Modules and Project status tabs (?tab=modules,
// ?tab=status). Phases and Modules are a list with the selected one's form beside it.
export default function AdminTrainingDesign() {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [phasePick, setPhasePick] = useState(leftOff.phasePick); // a phase number or 'new'; null: the first phase
  const [modulePick, setModulePick] = useState(leftOff.modulePick); // id: a module id or 'new'
  useEffect(() => {
    leftOff.phasePick = phasePick === 'new' ? null : phasePick;
    leftOff.modulePick = modulePick.id === 'new' ? { ...modulePick, id: null } : modulePick;
  }, [phasePick, modulePick]);
  const [formKey, setFormKey] = useState(0); // Cancel starts the form over
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [moduleSearch, setModuleSearch] = useState('');
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab') || '';

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/admin/training-design');
      setData(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the training design.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saved(message) {
    setGoalsOpen(false);
    setNotice(message);
    setError('');
    await load();
    window.dispatchEvent(new Event('admin-counts-changed'));
  }

  async function move(module, direction) {
    try {
      await axiosClient.post(`/admin/training-design/modules/${module.id}/move`, { direction });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not move the module.');
    }
  }

  async function deletePhase(phase) {
    if (!await confirm({ title: `Delete Phase ${phase.number}?`, message: `“${phase.name}” has no modules, so nothing else is lost.`, confirmLabel: 'Delete phase', danger: true })) return;
    try {
      const response = await axiosClient.delete(`/admin/training-design/phases/${phase.number}`);
      setPhasePick(null);
      await saved(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not delete the phase.');
    }
  }

  const phases = data?.phases || [];
  const goals = data?.goals || [];
  const specialists = data?.specialists || [];
  const allModules = phases.flatMap((phase) => phase.modules);
  const nextNumber = (phases.length ? Math.max(...phases.map((phase) => phase.number)) : 0) + 1;
  const visibleCount = (phase) => phase.modules.filter((module) => !module.hidden).length;

  // Phases tab: the picked phase, or the first; 'new' adds one.
  const addingPhase = phasePick === 'new' || !phases.length;
  const pickedPhase = addingPhase ? null : phases.find((phase) => phase.number === phasePick) || phases[0];
  // Modules tab: a phase's modules; the picked module, or the first; 'new' (or none yet) adds one.
  const modulePhase = phases.find((phase) => phase.number === modulePick.phase) || phases[0];
  const phaseModules = modulePhase?.modules || [];
  const addingModule = modulePick.id === 'new' || !phaseModules.length;
  const pickedModule = addingModule ? null : phaseModules.find((module) => module.id === modulePick.id) || phaseModules[0];
  const pickedIndex = pickedModule ? phaseModules.indexOf(pickedModule) : -1;
  // Searching lists matching module titles from every phase.
  const query = moduleSearch.toLowerCase();
  const listedModules = query
    ? phases.flatMap((phase) => phase.modules.filter((module) => module.title.toLowerCase().includes(query)).map((module) => ({ module, phase })))
    : phaseModules.map((module) => ({ module, phase: modulePhase }));
  const startOver = () => setFormKey((key) => key + 1);

  const header = {
    '': {
      title: 'Phases',
      meta: 'Click a phase to edit it.',
      actions: (
        <>
          <button type="button" onClick={() => { setNotice(''); setGoalsOpen(true); }} disabled={!data} className={headerButtonClass}>Main objectives</button>
          <button type="button" onClick={() => { setNotice(''); setPhasePick('new'); }} disabled={!data} className={headerPrimaryClass}>+ Add phase</button>
        </>
      ),
    },
    modules: {
      title: 'Modules',
      meta: modulePhase ? `Phase ${modulePhase.number} · ${modulePhase.name}` : 'Add a phase first.',
      actions: <button type="button" onClick={() => { setNotice(''); setModulePick({ phase: modulePhase?.number ?? null, id: 'new' }); }} disabled={!modulePhase} className={headerPrimaryClass}>+ Add module</button>,
    },
    status: {
      title: 'Project status',
      meta: 'Only Ongoing phases, and their modules, are shown to beneficiaries and specialists. A completed phase is hidden from them; everyone’s progress and certificates are kept.',
      actions: null,
    },
  }[tab] || { title: 'Modules', meta: '', actions: null };

  return (
    <>
      <AdminHeader title={header.title} meta={header.meta} actions={header.actions} below={<ModulesTabs />}>
        {tab === 'modules' && <SearchBox value={moduleSearch} onChange={setModuleSearch} placeholder="Module title…" label="Search modules" />}
      </AdminHeader>
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!data && !error && <SkeletonLines lines={8} label="Loading the training design…" className="rounded-2xl border border-stone-200 bg-white p-6" />}

      {data && tab === 'status' && (phases.length
        ? <ProjectStatus phases={phases} onSaved={saved} onError={(message) => { setNotice(''); setError(message); }} />
        : <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-slate-500">No phases yet. Add the first one on the Phases tab.</p>)}

      {data && tab === '' && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="space-y-2">
            {phases.map((phase) => (
              <ListCard key={phase.number} selected={phase === pickedPhase} onClick={() => { setNotice(''); setPhasePick(phase.number); }}>
                <span className="block font-bold text-brand-800">Phase {phase.number} · {phase.name}</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {periodText(phase.periodStart, phase.periodEnd) || phase.year || 'Period not set'} · {plural(visibleCount(phase), 'module', 'modules')} · {phase.status === 'completed' ? 'Completed' : 'Ongoing'}
                </span>
              </ListCard>
            ))}
            {!phases.length && <p className="rounded-xl border border-dashed border-stone-300 bg-white p-4 text-sm text-slate-500">No phases yet.</p>}
          </div>
          <PhaseForm
            key={`${pickedPhase?.number ?? 'new'}-${formKey}`}
            phase={pickedPhase}
            nextNumber={nextNumber}
            specialists={specialists}
            onClose={() => { if (addingPhase) setPhasePick(null); startOver(); }}
            onSaved={(message, number) => { setPhasePick(number); saved(message); }}
            onDelete={() => deletePhase(pickedPhase)}
          />
        </div>
      )}

      {data && tab === 'modules' && (
        phases.length ? (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-slate-700">
                Phase
                <select value={modulePhase.number} onChange={(event) => { setNotice(''); setModulePick({ phase: Number(event.target.value), id: null }); }} className={input}>
                  {phases.map((phase) => <option key={phase.number} value={phase.number}>Phase {phase.number} · {phase.name}</option>)}
                </select>
              </label>
              <ul className="space-y-2">
                {listedModules.map(({ module, phase }) => (
                  <li key={module.id}>
                    <ListCard selected={module.id === pickedModule?.id} onClick={() => { setNotice(''); setModulePick({ phase: phase.number, id: module.id }); }}>
                      {query && <span className="block text-xs font-semibold text-accent-600">Phase {phase.number}</span>}
                      <span className="flex justify-between gap-2">
                        <span className="font-semibold text-brand-800">{module.title}</span>
                        <span className="whitespace-nowrap text-xs text-slate-500">{module.hours} hours</span>
                      </span>
                      {(module.hidden || !module.criteria.length) && (
                        <span className="mt-0.5 block text-xs text-amber-800">{module.hidden ? 'Hidden' : 'No pre-assessment criteria yet'}</span>
                      )}
                    </ListCard>
                  </li>
                ))}
              </ul>
              {!listedModules.length && <p className="rounded-xl border border-dashed border-stone-300 bg-white p-4 text-sm text-slate-500">{query ? `No module matches “${moduleSearch}”.` : 'No modules in this phase yet.'}</p>}
              {/* The order the pre-assessment asks them in (within a phase, so not while searching). */}
              {!query && pickedModule && phaseModules.length > 1 && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  Order:
                  <button type="button" onClick={() => move(pickedModule, -1)} disabled={pickedIndex === 0} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-stone-50 disabled:opacity-40">▲ Move up</button>
                  <button type="button" onClick={() => move(pickedModule, 1)} disabled={pickedIndex === phaseModules.length - 1} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-stone-50 disabled:opacity-40">▼ Move down</button>
                </p>
              )}
            </div>
            <ModulePanel
              key={`${modulePhase.number}-${pickedModule?.id ?? 'new'}-${formKey}`}
              module={pickedModule}
              phaseNumber={modulePhase.number}
              phases={phases}
              allModules={allModules}
              goals={goals}
              onClose={() => { if (addingModule) setModulePick({ phase: modulePhase.number, id: null }); startOver(); }}
              onSaved={(message, picked) => { if (picked) setModulePick(picked); saved(message); }}
            />
          </div>
        ) : <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-slate-500">No phases yet. Add the first one on the Phases tab.</p>
      )}

      {goalsOpen && (
        <GoalsDialog
          goals={goals}
          phases={phases}
          onClose={() => setGoalsOpen(false)}
          onSaved={saved}
        />
      )}
    </>
  );
}
