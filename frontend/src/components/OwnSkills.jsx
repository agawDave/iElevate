import { useCallback, useEffect, useState } from 'react';
import axiosClient from '../api/axiosClient';
import { OWN_SKILL_LABELS, OWN_SKILL_LEVELS } from '../lib/profileLabels';
import { SkeletonLines } from './ui/Skeleton';
import { useConfirm } from '../context/ConfirmContext';

const LEVEL_STYLES = {
  beginner: 'bg-stone-100 text-slate-600',
  good: 'bg-brand-50 text-brand-700',
  very_good: 'bg-emerald-50 text-emerald-800',
};

// A beneficiary's own skills, read-only: "Typing · Very good" chips.
export function OwnSkillChips({ skills, empty = null }) {
  if (!skills?.length) return empty;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {skills.map((skill) => (
        <li key={skill.id} className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white py-0.5 pl-2.5 pr-1 text-sm text-slate-800 print:border-stone-400">
          {skill.name}
          <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${LEVEL_STYLES[skill.level] || ''}`}>{OWN_SKILL_LABELS[skill.level]}</span>
        </li>
      ))}
    </ul>
  );
}

const input = 'block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';

function LevelPicker({ value, onChange, name }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="How good you are">
      {OWN_SKILL_LEVELS.map((option) => (
        <label key={option.value} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium ${value === option.value ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50'}`}>
          <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
          {option.label}
        </label>
      ))}
    </div>
  );
}

// The beneficiary's skill profile on My Learning Plan: add, edit and remove
// skills they have from work, school or life, each with a level.
export default function OwnSkillsEditor() {
  const confirm = useConfirm();
  const [skills, setSkills] = useState(null);
  const [form, setForm] = useState({ id: null, name: '', level: 'good' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setSkills((await axiosClient.get('/users/me/own-skills')).data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load your skills.');
      setSkills([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(event) {
    event.preventDefault();
    if (saving || !form.name.trim()) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const body = { name: form.name, level: form.level };
      const response = form.id
        ? await axiosClient.put(`/users/me/own-skills/${form.id}`, body)
        : await axiosClient.post('/users/me/own-skills', body);
      setNotice(response.data.message);
      setForm({ id: null, name: '', level: 'good' });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the skill.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(skill) {
    if (!await confirm({ title: `Remove “${skill.name}”?`, message: 'It comes off your skill profile and portfolio.', confirmLabel: 'Remove', danger: true })) return;
    setError('');
    setNotice('');
    try {
      const response = await axiosClient.delete(`/users/me/own-skills/${skill.id}`);
      setNotice(response.data.message);
      if (form.id === skill.id) setForm({ id: null, name: '', level: 'good' });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not remove the skill.');
    }
  }

  if (!skills) return <SkeletonLines lines={3} label="Loading your skills…" />;
  return (
    <div className="space-y-4">
      {skills.length ? (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {skills.map((skill) => (
            <li key={skill.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 ${form.id === skill.id ? 'bg-brand-50/50' : ''}`}>
              <span className="flex items-center gap-2 text-sm text-slate-900">
                {skill.name}
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEVEL_STYLES[skill.level]}`}>{OWN_SKILL_LABELS[skill.level]}</span>
              </span>
              <span className="flex gap-1">
                <button type="button" onClick={() => { setForm({ id: skill.id, name: skill.name, level: skill.level }); setNotice(''); setError(''); }} className="rounded px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50">Edit</button>
                <button type="button" onClick={() => remove(skill)} className="rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600">Remove</button>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="rounded-xl border border-dashed border-stone-300 px-3 py-4 text-sm text-slate-500">No skills added yet. Add what you can already do, like typing, cooking, selling online or using Canva.</p>}

      <form onSubmit={save} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
        <p className="mb-2 text-sm font-semibold text-slate-800">{form.id ? 'Edit skill' : 'Add a skill'}</p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            maxLength={100}
            placeholder="e.g. Typing, Canva, Bookkeeping"
            aria-label="Skill"
            className={`${input} max-w-xs flex-1`}
          />
          <LevelPicker value={form.level} onChange={(level) => setForm((current) => ({ ...current, level }))} name="own-skill-level" />
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        {notice && <p role="status" className="mt-2 text-sm text-emerald-700">{notice}</p>}
        <div className="mt-3 flex gap-2">
          <button type="submit" disabled={saving || !form.name.trim()} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-40">
            {saving ? 'Saving…' : form.id ? 'Save skill' : 'Add skill'}
          </button>
          {form.id && <button type="button" onClick={() => setForm({ id: null, name: '', level: 'good' })} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>}
        </div>
      </form>
    </div>
  );
}
