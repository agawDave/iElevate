import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { adminModuleBuilderPath } from '../../lib/moduleStatus';
import { AdminHeader, DetailPanel, SearchBox } from '../../components/admin/Directory';
import ModulesTabs from '../../components/admin/ModulesTabs';
import { headerButtonClass, headerPrimaryClass } from '../../components/layout/PageHeader';
import { SkeletonLines } from '../../components/ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContext';

// Training design: the project leader manages the ELEVATE phases (each with the
// year it was created) and the modules made for each phase. Every visible module
// is offered: beneficiaries are matched for it, and specialists can pick it and
// make their own module for it. The pre-assessment asks the questions written
// under each main objective ("goals" in the code), each checking a module.

// What each answer means, [never, with help, on my own]: none written yet.
// (Defined before EMPTY_MODULE, which uses it.)
const NO_CRITERIA = ['', '', ''];
const EMPTY_MODULE = { title: '', hours: 8, description: '', competencies: '', topics: '', task: '', taskCriteria: NO_CRITERIA, needs: [], usesComputer: false, foundation: false, note: '' };
const MAX_QUESTIONS = 40;
// How much a question counts toward its module's score (weighted average).
const WEIGHTS = [
  { value: 1, label: '1 · Normal' },
  { value: 2, label: '2' },
  { value: 3, label: '3 · Important' },
  { value: 4, label: '4' },
  { value: 5, label: '5 · Most important' },
];
const ANSWERS = ['Never', 'With help', 'On my own'];
const CRITERIA_HINTS = ['e.g. Haven’t opened Canva yet', 'e.g. Can edit a template if someone shows me', 'e.g. Can make one from a blank page and download it'];

// What each answer to a pre-assessment question means. Beneficiaries see these
// under Never / With help / On my own, so they rate themselves the same way.
function CriteriaInputs({ value, onChange, idPrefix }) {
  const criteria = value || NO_CRITERIA;
  return (
    <fieldset className="mt-2">
      <legend className="text-sm font-medium text-slate-700">What each answer means <span className="font-normal text-slate-500">(optional, shown to beneficiaries)</span></legend>
      <div className="mt-1 space-y-1.5">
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
    </fieldset>
  );
}
const input = 'mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function ModuleRow({ module, goalLabels, onEdit, onMove, first, last }) {
  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-stone-100 px-3 py-2.5 first:border-t-0">
      <div className="flex flex-col items-center">
        <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label={`Move ${module.title} up`} className="px-1 text-[11px] leading-tight text-slate-400 hover:text-brand-600 disabled:opacity-30">▲</button>
        <button type="button" onClick={() => onMove(1)} disabled={last} aria-label={`Move ${module.title} down`} className="px-1 text-[11px] leading-tight text-slate-400 hover:text-brand-600 disabled:opacity-30">▼</button>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{module.title}<span className="ml-2 text-xs font-medium tabular-nums text-slate-400">{module.hours} h</span></p>
        {module.task && <p className="text-xs text-slate-600"><span className="text-slate-400">Pre-assessment:</span> {module.task}</p>}
        {(module.competencies.length > 0 || module.topics.length > 0) && (
          <p className="text-xs text-slate-500">{[module.competencies.length && plural(module.competencies.length, 'competency', 'competencies'), module.topics.length && plural(module.topics.length, 'topic', 'topics')].filter(Boolean).join(' · ')}</p>
        )}
        <div className="mt-1 flex flex-wrap gap-1">
          {module.goals.map((goal) => <span key={goal} title={goalLabels.get(goal)} className="max-w-[14rem] truncate rounded-full bg-brand-50 px-2 text-[11px] font-semibold text-brand-600">{goalLabels.get(goal) || goal}</span>)}
          {module.hidden && <span className="rounded-full bg-amber-50 px-2 text-[11px] font-semibold text-amber-800">Hidden</span>}
          {module.learners > 0 && <span className="rounded-full bg-stone-100 px-2 text-[11px] font-semibold text-slate-600">{plural(module.learners, 'learner', 'learners')}</span>}
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-1.5">
        {!module.hidden && (
          <Link to={adminModuleBuilderPath(module.id)} title="Build the materials and pre/post-test for a specialist" className="rounded-lg border border-brand-600 bg-white px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50">Content</Link>
        )}
        <button type="button" onClick={onEdit} className="rounded-lg border border-stone-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-stone-50">Edit</button>
      </div>
    </li>
  );
}

function PhaseCard({ phase, modules = phase.modules, specialistNames = new Map(), goalLabels, searching = false, open, onToggle, onAddModule, onEditModule, onMove, onEditPhase, onDeletePhase }) {
  const visible = phase.modules.filter((module) => !module.hidden);
  const moduleHours = visible.reduce((sum, module) => sum + module.hours, 0);
  const period = periodText(phase.periodStart, phase.periodEnd);
  const completed = phase.status === 'completed';
  return (
    <section className={`overflow-hidden rounded-2xl border border-stone-200 ${completed ? 'bg-stone-50' : 'bg-white'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-left">
          <span className="w-3 text-xs text-slate-400" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <h2 className={`text-base font-extrabold ${completed ? 'text-slate-500' : 'text-brand-800'}`}>Phase {phase.number} · {phase.name}</h2>
          {completed
            ? <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-bold text-slate-600">Completed</span>
            : <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">Ongoing</span>}
          {period
            ? <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold tabular-nums text-brand-700">{period}</span>
            : phase.year
              ? <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold tabular-nums text-brand-700">{phase.year}</span>
              : <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800">Period not set</span>}
        </button>
        <span className="ml-auto text-xs tabular-nums text-slate-500">
          {plural(visible.length, 'module', 'modules')}{phase.modules.length > visible.length ? ` · ${phase.modules.length - visible.length} hidden` : ''} · {phase.hours ?? moduleHours} hours
        </span>
        <button type="button" onClick={onEditPhase} className="text-xs font-semibold text-brand-600 hover:underline">Edit phase</button>
      </div>
      {open && (
        <div className="border-t border-stone-100 px-5 pb-5">
          {completed && <p className="mt-4 rounded-lg bg-stone-100 px-3 py-2 text-sm text-slate-600">Completed: beneficiaries and specialists don&apos;t see this phase or its modules. Anyone still learning one keeps their progress. Edit the phase to make it ongoing again.</p>}
          <p className="mt-4 text-sm text-slate-600">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Specialists: </span>
            {phase.specialistIds?.length
              ? phase.specialistIds.map((id) => specialistNames.get(id) || 'Former specialist').join(', ')
              : 'Open to every specialist'}
          </p>
          {(phase.mainObjective || phase.specificObjectives?.length > 0) && (
            <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              {phase.mainObjective && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Main objective</h3>
                  <p className="mt-1 whitespace-pre-line text-slate-700">{phase.mainObjective}</p>
                </div>
              )}
              {phase.specificObjectives?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Specific objectives</h3>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-slate-700">
                    {phase.specificObjectives.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
                  </ol>
                </div>
              )}
            </div>
          )}
          {modules.length ? (
            <ul className="mt-4 rounded-xl border border-stone-200">
              {modules.map((module, index) => (
                <ModuleRow
                  key={module.id}
                  module={module}
                  goalLabels={goalLabels}
                  // Moving swaps with the real neighbour, so it's off while a search hides some modules.
                  first={searching || index === 0}
                  last={searching || index === modules.length - 1}
                  onEdit={() => onEditModule(module)}
                  onMove={(direction) => onMove(module, direction)}
                />
              ))}
            </ul>
          ) : <p className="mt-4 rounded-xl border border-dashed border-stone-300 p-4 text-sm text-slate-500">No modules yet. Add the first module for this phase; specialists can then pick it and make their module for it.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={onAddModule} className="rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">+ Add module</button>
            {!phase.modules.length && <button type="button" onClick={onDeletePhase} className="text-sm font-semibold text-red-600 hover:underline">Delete this phase</button>}
          </div>
        </div>
      )}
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
    // Edited one per line.
    taskCriteria: module?.taskCriteria || NO_CRITERIA,
    competencies: (module?.competencies || []).join('\n'),
    topics: (module?.topics || []).join('\n'),
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const others = allModules.filter((other) => other.id !== module?.id && !other.hidden);
  const update = (changes) => setForm((previous) => ({ ...previous, ...changes }));
  const toggleIn = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = {
      title: form.title, phase: Number(form.phase), hours: Number(form.hours), description: form.description,
      competencies: form.competencies, topics: form.topics, task: form.task, taskCriteria: form.taskCriteria,
      needs: form.needs, usesComputer: form.usesComputer, foundation: form.foundation, note: form.note,
    };
    try {
      const response = module
        ? await axiosClient.put(`/admin/training-design/modules/${module.id}`, body)
        : await axiosClient.post('/admin/training-design/modules', body);
      onSaved(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the module.');
      setSaving(false);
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
    <DetailPanel open title={module ? 'Edit module' : `Add a module · Phase ${phaseNumber}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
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

        <section className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
          <h3 className="text-sm font-bold text-brand-800">In the pre-assessment</h3>
          <label className="block text-sm font-medium text-slate-700">
            Module task
            <input value={form.task} onChange={(event) => update({ task: event.target.value })} maxLength={200} placeholder="e.g. Make a poster or social media graphic in Canva" className={input} />
            <span className="mt-1 block text-xs font-normal text-slate-500">Asked under &ldquo;{goals.find((goal) => goal.startPhase !== null)?.label || 'Not sure yet'}&rdquo;, and offered as the first wording when you add a question for this module.</span>
          </label>
          <CriteriaInputs value={form.taskCriteria} onChange={(taskCriteria) => update({ taskCriteria })} idPrefix="task-criteria" />
          <div>
            <p className="text-sm font-medium text-slate-700">Asked under these main objectives</p>
            <p className="mt-1 text-sm text-slate-600">
              {module?.goals?.length
                ? goals.filter((goal) => module.goals.includes(goal.value)).map((goal) => goal.label).join(' · ')
                : 'None yet.'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Add or change the questions with <span className="font-semibold">Main objectives</span> at the top of this page.</p>
          </div>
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
    </DetailPanel>
  );
}

// Add a phase (it gets the next number) or edit one: title, status, hours,
// inclusive period, main objective and specific objectives.
function PhaseDialog({ phase, nextNumber, specialists = [], onClose, onSaved }) {
  const thisYear = new Date().getFullYear();
  const [form, setForm] = useState(() => ({
    name: phase?.name || '',
    status: phase?.status || 'ongoing',
    hours: phase?.hours ?? '',
    periodStart: phase ? (phase.periodStart || '') : `${thisYear}-01`,
    periodEnd: phase ? (phase.periodEnd || '') : `${thisYear}-12`,
    mainObjective: phase?.mainObjective || '',
    specificObjectives: phase?.specificObjectives?.length ? phase.specificObjectives : [''],
    specialistIds: phase?.specialistIds || [],
  }));
  const [specialistQuery, setSpecialistQuery] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const number = phase ? phase.number : nextNumber;
  const update = (changes) => setForm((previous) => ({ ...previous, ...changes }));
  const setSpecific = (index, value) => update({ specificObjectives: form.specificObjectives.map((item, i) => (i === index ? value : item)) });
  const moduleHours = (phase?.modules || []).filter((module) => !module.hidden).reduce((sum, module) => sum + module.hours, 0);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = {
      ...form,
      hours: form.hours === '' ? null : Number(form.hours),
      specificObjectives: form.specificObjectives.map((item) => item.trim()).filter(Boolean),
    };
    try {
      const response = phase
        ? await axiosClient.patch(`/admin/training-design/phases/${phase.number}`, body)
        : await axiosClient.post('/admin/training-design/phases', body);
      onSaved(response.data.message, phase ? phase.number : response.data.data.number);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the phase.');
      setSaving(false);
    }
  }

  return (
    <DetailPanel open title={phase ? `Edit Phase ${number}` : `Add Phase ${number}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {!phase && <p className="text-sm text-slate-500">A new phase of ELEVATE. Add its modules next, and specialists can pick them and make their own module for each.</p>}
        <label className="block text-sm font-medium text-slate-700">
          Title
          <input value={form.name} onChange={(event) => update({ name: event.target.value })} maxLength={120} placeholder="e.g. E-commerce and Online Selling" className={input} autoFocus />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Status</legend>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {[['ongoing', 'Ongoing', 'Shown to beneficiaries and specialists'], ['completed', 'Completed', 'Hidden from them; progress is kept']].map(([value, label, hint]) => (
              <label key={value} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${form.status === value ? 'border-brand-600 bg-brand-50' : 'border-stone-300 bg-white'}`}>
                <input type="radio" name="phase-status" value={value} checked={form.status === value} onChange={() => update({ status: value })} className="mt-0.5 h-4 w-4 text-brand-600" />
                <span><span className="font-semibold text-slate-800">{label}</span><span className="block text-xs text-slate-500">{hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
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
        <label className="block text-sm font-medium text-slate-700">
          Main objective
          <textarea value={form.mainObjective} onChange={(event) => update({ mainObjective: event.target.value })} rows={3} maxLength={1000} placeholder="What the phase as a whole sets out to achieve" className={input} />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Specific objectives</legend>
          <ol className="mt-1 space-y-2">
            {form.specificObjectives.map((item, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="w-5 text-right text-xs tabular-nums text-slate-400">{index + 1}.</span>
                <input value={item} onChange={(event) => setSpecific(index, event.target.value)} maxLength={300} placeholder="e.g. Create a professional online profile" aria-label={`Specific objective ${index + 1}`} className={input.replace('mt-1 ', '')} />
                <button type="button" onClick={() => update({ specificObjectives: form.specificObjectives.filter((_, i) => i !== index) })} aria-label={`Remove specific objective ${index + 1}`} className="px-1 text-sm text-slate-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ol>
          {form.specificObjectives.length < 15 && (
            <button type="button" onClick={() => update({ specificObjectives: [...form.specificObjectives, ''] })} className="mt-2 text-sm font-semibold text-brand-600 hover:underline">+ Add a specific objective</button>
          )}
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Assign specialists</legend>
          <p className="text-xs text-slate-500">
            {form.specialistIds.length
              ? `Only these ${plural(form.specialistIds.length, 'specialist', 'specialists')} can pick this phase's modules and be matched with its beneficiaries.`
              : 'No one assigned: every specialist can pick this phase’s modules. Assign some to keep the phase to them.'}
          </p>
          {specialists.length > 6 && (
            <input value={specialistQuery} onChange={(event) => setSpecialistQuery(event.target.value)} placeholder="Find a specialist…" aria-label="Find a specialist" className={input} />
          )}
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-stone-200 p-2">
            {!specialists.length && <li className="px-1 text-sm text-slate-500">No active specialists yet.</li>}
            {specialists
              .filter((person) => form.specialistIds.includes(person.id) || `${person.name} ${person.email}`.toLowerCase().includes(specialistQuery.toLowerCase()))
              .map((person) => (
                <li key={person.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-stone-50">
                    <input
                      type="checkbox"
                      checked={form.specialistIds.includes(person.id)}
                      onChange={() => update({ specialistIds: form.specialistIds.includes(person.id) ? form.specialistIds.filter((id) => id !== person.id) : [...form.specialistIds, person.id] })}
                      className="h-4 w-4 rounded border-stone-300 text-brand-600"
                    />
                    <span className="min-w-0 truncate"><span className="font-medium text-slate-800">{person.name}</span> <span className="text-xs text-slate-500">{person.email}</span></span>
                  </label>
                </li>
              ))}
          </ul>
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 border-t border-stone-100 pt-4">
          <button type="submit" disabled={saving} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">{saving ? 'Saving…' : phase ? 'Save phase' : `Add Phase ${number}`}</button>
          <button type="button" onClick={onClose} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>
        </div>
      </form>
    </DetailPanel>
  );
}

const MONTH = new Intl.DateTimeFormat('en', { month: 'short' });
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

// One main objective's pre-assessment questions: each is rated Never / With
// help / On my own and checks one module (several can check the same module;
// their ratings are averaged). Saved together, in this order.
function QuestionsPanel({ goal, phases, onClose, onSaved }) {
  const [rows, setRows] = useState(() => goal.questions.map((question) => ({ key: question.id, moduleId: question.moduleId, prompt: question.prompt, criteria: question.criteria || NO_CRITERIA, weight: question.weight || 1 })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const modules = phases.flatMap((phase) => phase.modules);
  const moduleById = new Map(modules.map((module) => [module.id, module]));
  const setRow = (key, changes) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  const move = (index, direction) => setRows((current) => {
    const next = [...current];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    return next;
  });
  // Picking a module fills an empty question with that module's own task.
  // An empty question also takes the task's answer descriptions.
  const pickModule = (row, moduleId) => {
    const empty = !row.prompt.trim();
    setRow(row.key, {
      moduleId,
      prompt: empty ? (moduleById.get(moduleId)?.task || '') : row.prompt,
      criteria: empty && !row.criteria.some((item) => item.trim()) ? (moduleById.get(moduleId)?.taskCriteria || NO_CRITERIA) : row.criteria,
    });
  };

  // This question's share of its module's score: its weight over the weights
  // of every question about the same module.
  const shareText = (row) => {
    const same = rows.filter((other) => Number(other.moduleId) === Number(row.moduleId));
    const total = same.reduce((sum, other) => sum + (Number(other.weight) || 1), 0);
    if (same.length === 1) return `The only question on ${moduleById.get(Number(row.moduleId))?.title}: it decides the module alone.`;
    return `${Math.round(((Number(row.weight) || 1) / total) * 100)}% of the score for ${moduleById.get(Number(row.moduleId))?.title} (${same.length} questions).`;
  };

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await axiosClient.put(`/admin/training-design/goals/${encodeURIComponent(goal.value)}/questions`, {
        questions: rows.map((row) => ({ moduleId: Number(row.moduleId), prompt: row.prompt, criteria: row.criteria, weight: Number(row.weight) || 1 })),
      });
      onSaved(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the questions.');
      setSaving(false);
    }
  }

  return (
    <DetailPanel open title={`Questions · ${goal.label}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-slate-600">
          Beneficiaries who choose &ldquo;{goal.label}&rdquo; rate each question Never, With help or On my own. Each question checks one module:
          when every question about a module is &ldquo;On my own&rdquo;, they already know it; otherwise it becomes one of their topics.
          When a module has several questions, its score is their weighted average: give the questions that matter most for the module a higher weight.
        </p>
        {!rows.length && <p className="rounded-xl border border-dashed border-stone-300 p-4 text-sm text-slate-500">No questions yet. Until you add some, this main objective isn&apos;t offered in the pre-assessment.</p>}
        <ol className="space-y-3">
          {rows.map((row, index) => {
            const chosen = moduleById.get(Number(row.moduleId));
            return (
              <li key={row.key} className="rounded-xl border border-stone-200 bg-white p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Question {index + 1}</span>
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move question ${index + 1} up`} className="px-1.5 text-xs text-slate-400 hover:text-brand-600 disabled:opacity-30">▲</button>
                    <button type="button" onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label={`Move question ${index + 1} down`} className="px-1.5 text-xs text-slate-400 hover:text-brand-600 disabled:opacity-30">▼</button>
                    <button type="button" onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))} className="ml-1 text-xs font-semibold text-red-600 hover:underline">Remove</button>
                  </span>
                </div>
                <label className="mt-2 block text-sm font-medium text-slate-700">
                  Module it checks
                  <select value={row.moduleId || ''} onChange={(event) => pickModule(row, Number(event.target.value))} className={input}>
                    <option value="" disabled>Choose a module…</option>
                    {phases.map((phase) => (
                      <optgroup key={phase.number} label={`Phase ${phase.number} · ${phase.name}`}>
                        {phase.modules.filter((module) => !module.hidden || module.id === Number(row.moduleId)).map((module) => (
                          <option key={module.id} value={module.id}>{module.title}{module.hidden ? ' (hidden: not asked)' : ''}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block text-sm font-medium text-slate-700">
                  Question
                  <input value={row.prompt} onChange={(event) => setRow(row.key, { prompt: event.target.value })} maxLength={200} placeholder={chosen?.task || 'e.g. Make a chart from a table in Google Sheets'} className={input} />
                </label>
                <CriteriaInputs value={row.criteria} onChange={(criteria) => setRow(row.key, { criteria })} idPrefix={`criteria-${row.key}`} />
                <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
                  <label className="block text-sm font-medium text-slate-700">
                    Weight
                    <select value={row.weight} onChange={(event) => setRow(row.key, { weight: Number(event.target.value) })} className={input.replace('w-full', 'w-48')}>
                      {WEIGHTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  {chosen && <p className="pb-2 text-xs text-slate-500">{shareText(row)}</p>}
                </div>
              </li>
            );
          })}
        </ol>
        {rows.length < MAX_QUESTIONS && (
          <button type="button" onClick={() => setRows((current) => [...current, { key: `new-${Date.now()}`, moduleId: '', prompt: '', criteria: NO_CRITERIA, weight: 1 }])} className="rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">
            + Add a question
          </button>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 border-t border-stone-100 pt-4">
          <button type="submit" disabled={saving} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">{saving ? 'Saving…' : 'Save questions'}</button>
          <button type="button" onClick={onClose} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>
        </div>
      </form>
    </DetailPanel>
  );
}

// The answers to "What is your main objective in joining ELEVATE?" in the
// pre-assessment: rename, add or remove them, then save them together. Each
// saved one (except "Not sure yet") has its Questions.
function GoalsDialog({ goals, phases, onClose, onSaved, onQuestions }) {
  const [rows, setRows] = useState(() => goals.map((goal) => ({ ...goal, key: goal.value })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Questions open only for saved objectives, with no unsaved edits here.
  const dirty = rows.length !== goals.length || rows.some((row, index) => row.value !== goals[index]?.value || row.label !== goals[index]?.label || row.startPhase !== goals[index]?.startPhase);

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
          <p className="text-sm text-slate-500">The answers to &ldquo;What is your main objective in joining ELEVATE?&rdquo; in the pre-assessment. Each one has its own questions; beneficiaries are asked the questions of the objective they choose.</p>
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
                      <button
                        type="button"
                        onClick={() => onQuestions(saved)}
                        disabled={!saved || dirty}
                        title={!saved || dirty ? 'Save the main objectives first' : undefined}
                        className="rounded-lg border border-brand-600 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:border-stone-300 disabled:text-slate-400"
                      >
                        Questions{saved ? ` (${saved.questions.length})` : ''}
                      </button>
                      <button type="button" onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))} aria-label={`Remove main objective ${index + 1}`} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>
                    </span>
                  )}
              </li>
            );
          })}
        </ol>
        <button type="button" onClick={addRow} className="self-start rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">+ Add a main objective</button>
        <p className="text-xs text-slate-500">
          After adding a main objective, save, then add its questions with its Questions button; it&apos;s offered once it has some. A main objective can be removed only when no beneficiary chose it (its questions go with it); you can always rename it.
          The last one is for beneficiaries without a main objective yet (they can also type a specific objective): choose the phase it starts from, or All phases. It asks each module&apos;s own task, and they move on to the next phase once they finish one.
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

export default function AdminTrainingDesign() {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openPhases, setOpenPhases] = useState(null);
  const [panel, setPanel] = useState(null); // { phase, moduleId | null }
  const [phaseDialog, setPhaseDialog] = useState(null); // { phase | null }
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [questionsFor, setQuestionsFor] = useState(null); // a main objective's value
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/admin/training-design');
      setData(response.data.data);
      // The newest phase starts open.
      setOpenPhases((current) => current || new Set(response.data.data.phases.slice(-1).map((phase) => phase.number)));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the training design.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saved(message, openNumber) {
    setPanel(null);
    setPhaseDialog(null);
    setGoalsOpen(false);
    setQuestionsFor(null);
    setNotice(message);
    setError('');
    if (openNumber) setOpenPhases((current) => new Set([...(current || []), openNumber]));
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
      await saved(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not delete the phase.');
    }
  }

  const phases = data?.phases || [];
  const goals = data?.goals || [];
  const goalLabels = new Map(goals.map((goal) => [goal.value, goal.label]));
  const specialists = data?.specialists || [];
  const specialistNames = new Map(specialists.map((person) => [person.id, person.name]));
  const allModules = phases.flatMap((phase) => phase.modules);
  const panelModule = panel?.moduleId ? allModules.find((module) => module.id === panel.moduleId) : null;
  const nextNumber = (phases.length ? Math.max(...phases.map((phase) => phase.number)) : 0) + 1;
  const offered = allModules.filter((module) => !module.hidden).length;
  const words = query.toLowerCase();
  const has = (texts) => texts.some((text) => String(text ?? '').toLowerCase().includes(words));
  // A phase that matches (name, "Phase 4", year, period, status) shows all its modules; otherwise only the matching ones.
  const phaseMatches = (phase) => has([`Phase ${phase.number}`, phase.name, phase.year, periodText(phase.periodStart, phase.periodEnd), phase.status]);
  const shown = phases
    .map((phase) => ({ phase, modules: phaseMatches(phase) ? phase.modules : phase.modules.filter((module) => has([module.title, module.task, module.description])) }))
    .filter(({ phase, modules }) => modules.length || phaseMatches(phase));

  return (
    <>
      <AdminHeader
        title="Modules"
        below={<ModulesTabs />}
        meta={`The ELEVATE phases and their modules. All ${offered} visible modules are offered to beneficiaries and specialists.`}
      >
        <SearchBox value={query} onChange={setQuery} placeholder="Phase, module or task…" label="Search phases and modules" />
        <button type="button" onClick={() => { setNotice(''); setGoalsOpen(true); }} disabled={!data} className={headerButtonClass}>Main objectives</button>
        <button type="button" onClick={() => { setNotice(''); setPhaseDialog({ phase: null }); }} disabled={!data} className={headerPrimaryClass}>+ Add phase</button>
      </AdminHeader>
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!data && !error && <SkeletonLines lines={8} label="Loading the training design…" className="rounded-2xl border border-stone-200 bg-white p-6" />}
      {data && !phases.length && <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-slate-500">No phases yet. Add the first phase to start the training design.</p>}
      <div className="space-y-3">
        {words && !shown.length && <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-slate-500">No phase or module matches “{query}”.</p>}
        {shown.map(({ phase, modules }) => (
          <PhaseCard
            key={phase.number}
            phase={phase}
            modules={modules}
            specialistNames={specialistNames}
            goalLabels={goalLabels}
            searching={modules.length < phase.modules.length}
            open={Boolean(words || openPhases?.has(phase.number))}
            onToggle={() => setOpenPhases((current) => {
              const next = new Set(current);
              if (next.has(phase.number)) next.delete(phase.number); else next.add(phase.number);
              return next;
            })}
            onAddModule={() => { setNotice(''); setPanel({ phase: phase.number, moduleId: null }); }}
            onEditModule={(module) => { setNotice(''); setPanel({ phase: phase.number, moduleId: module.id }); }}
            onMove={move}
            onEditPhase={() => { setNotice(''); setPhaseDialog({ phase }); }}
            onDeletePhase={() => deletePhase(phase)}
          />
        ))}
      </div>
      {panel && (panel.moduleId === null || panelModule) && (
        <ModulePanel key={`${panel.phase}:${panel.moduleId}`} module={panelModule} phaseNumber={panel.phase} phases={phases} allModules={allModules} goals={goals} onClose={() => setPanel(null)} onSaved={(message) => saved(message, panel.phase)} />
      )}
      {goalsOpen && (
        <GoalsDialog
          goals={goals}
          phases={phases}
          onClose={() => setGoalsOpen(false)}
          onSaved={saved}
          onQuestions={(goal) => { setGoalsOpen(false); setQuestionsFor(goal.value); }}
        />
      )}
      {questionsFor && goals.some((goal) => goal.value === questionsFor) && (
        <QuestionsPanel
          key={questionsFor}
          goal={goals.find((goal) => goal.value === questionsFor)}
          phases={phases}
          onClose={() => { setQuestionsFor(null); setGoalsOpen(true); }}
          onSaved={saved}
        />
      )}
      {phaseDialog && <PhaseDialog phase={phaseDialog.phase} nextNumber={nextNumber} specialists={specialists} onClose={() => setPhaseDialog(null)} onSaved={saved} />}
    </>
  );
}
