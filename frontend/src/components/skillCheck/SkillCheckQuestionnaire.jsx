import { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { SkeletonLines } from '../ui/Skeleton';

// ELEVATE skill check (Orientation, Pre-test, Profiling): one general page for
// every beneficiary. Their main objective ("goal" in the code), then the
// questions the admin wrote for it, each rated Never / With help / On my own
// ("Not sure yet": each module's own task for the phase the admin chose, or
// all of them). Each question checks a module; the server averages a module's
// ratings and picks topics.

// Demographic data (sex, age, work, barangay) lives on the Profile, not here.
const EMPTY_PROFILE = {
  goalTrack: '',
  usedComputer: null,
};
const GOAL_OTHER_MAX = 150;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function OptionCard({ name, checked, onChange, children, type = 'radio' }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm transition ${checked ? 'border-brand-300 bg-brand-50' : 'border-stone-200 hover:bg-stone-50'}`}>
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className={`mt-0.5 h-4 w-4 border-stone-300 text-brand-600 focus:ring-brand-500 ${type === 'checkbox' ? 'rounded' : ''}`}
      />
      <span className="min-w-0 flex-1 text-slate-800">{children}</span>
    </label>
  );
}

// One question row: "slug-index" identifies it (index: its place among the
// questions about that module).
const rowKey = (row) => `${row.slug}-${row.index}`;

// One numbered criterion with joined Never | With help | On my own buttons.
// criteria: what each answer means ([never, with help, on my own]); the chosen
// one shows under the question so everyone rates themselves the same way.
function TaskRow({ id, number, prompt, criteria, value, scale, onChange, missing }) {
  const meaning = value !== undefined ? criteria?.[value] : '';
  return (
    <fieldset
      id={`question-${id}`}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-stone-100 py-3 ${missing ? '-mx-2 rounded-lg bg-red-50 px-2' : ''}`}
    >
      <legend className="sr-only">{prompt}</legend>
      <div className="min-w-0 flex-[1_1_16rem]" aria-hidden="true">
        <p className="text-sm font-semibold text-slate-800">{number}. {prompt}</p>
        {meaning && <p className="mt-0.5 text-xs text-slate-500">{meaning}</p>}
      </div>
      <div className="inline-flex overflow-hidden rounded-lg border border-stone-300" role="radiogroup" aria-label={prompt}>
        {scale.map((option, index) => {
          const checked = value === option.value;
          return (
            <label
              key={option.value}
              className={`flex min-h-10 cursor-pointer items-center px-3 text-xs font-bold transition focus-within:ring-2 focus-within:ring-inset focus-within:ring-brand-500 ${index ? 'border-l border-stone-300' : ''} ${checked ? 'bg-brand-600 text-white' : 'bg-white text-slate-700 hover:bg-stone-50'}`}
            >
              <input
                type="radio"
                name={`rating-${id}`}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function SkillCheckQuestionnaire({ initialProfile, onComplete }) {
  const [questionnaire, setQuestionnaire] = useState(null);
  const [profile, setProfile] = useState(() => ({
    goalTrack: initialProfile?.goalTrack || EMPTY_PROFILE.goalTrack,
    // "Specific objective": their own, typed, saved with "Not sure yet" (goalTrack) and asked about like it.
    otherGoal: Boolean(initialProfile?.goalOther),
    goalOther: initialProfile?.goalOther || '',
    usedComputer: initialProfile?.usedComputer ?? EMPTY_PROFILE.usedComputer,
  }));
  const [ratings, setRatings] = useState({}); // row key -> rating
  const [missingRow, setMissingRow] = useState('');
  // The module cards that are open; null: only the first one.
  const [openSlugs, setOpenSlugs] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    axiosClient.get('/elevate/skill-check')
      .then((response) => { if (active) setQuestionnaire(response.data.data); })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Unable to load the pre-assessment.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // The objective's questions (none until one is chosen), in the admin's order,
  // except those about computer topics for someone who has never used a
  // computer: they start from the basics without being asked.
  const rows = useMemo(() => {
    if (!questionnaire) return [];
    const track = questionnaire.tracks.find((item) => item.value === profile.goalTrack);
    if (!track) return [];
    const computerBased = new Set(questionnaire.topics.filter((topic) => topic.computerBased).map((topic) => topic.slug));
    return track.rows.filter((row) => profile.usedComputer !== false || !computerBased.has(row.slug));
  }, [questionnaire, profile.goalTrack, profile.usedComputer]);

  function updateProfile(changes) {
    setProfile((current) => ({ ...current, ...changes }));
    // Another objective asks other modules: start again from the first one open.
    if (changes.goalTrack !== undefined) setOpenSlugs(null);
    setError('');
  }

  const firstSlug = rows[0]?.slug;
  const isOpen = (slug) => (openSlugs ? openSlugs.has(slug) : slug === firstSlug);
  function toggle(slug) {
    setOpenSlugs((current) => {
      const next = new Set(current || [firstSlug]);
      if (next.has(slug)) next.delete(slug); else next.add(slug);
      return next;
    });
  }

  function rate(key, value) {
    setRatings((current) => ({ ...current, [key]: value }));
    setMissingRow('');
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (!profile.goalTrack) return setError('Choose your main objective for joining ELEVATE.');
    if (profile.otherGoal && !profile.goalOther.trim()) return setError('Type your specific objective, or choose one of the answers.');
    if (profile.usedComputer === null) return setError('Tell us whether you have used a computer before.');
    const unanswered = rows.find((row) => ratings[rowKey(row)] === undefined);
    if (unanswered) {
      setMissingRow(rowKey(unanswered));
      // Open its module first; scroll once it has rendered.
      setOpenSlugs((current) => new Set([...(current || [firstSlug]), unanswered.slug]));
      setTimeout(() => document.getElementById(`question-${rowKey(unanswered)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      return setError('Answer every row in the list.');
    }
    // Each module's ratings, in the order of its questions.
    const answers = {};
    rows.forEach((row) => {
      answers[row.slug] = answers[row.slug] || { ratings: [] };
      answers[row.slug].ratings[row.index] = ratings[rowKey(row)];
    });

    setSaving(true);
    setError('');
    try {
      const response = await axiosClient.post('/elevate/skill-check/me', {
        profile: {
          goalTrack: profile.goalTrack,
          goalOther: profile.otherGoal ? profile.goalOther.trim() : null,
          usedComputer: profile.usedComputer,
        },
        answers,
      });
      onComplete?.(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to save your pre-assessment.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <SkeletonLines lines={6} label="Loading the pre-assessment…" />;
  if (!questionnaire) return <p role="alert" className="text-sm text-red-600">{error}</p>;

  const answeredCount = rows.filter((row) => ratings[rowKey(row)] !== undefined).length;
  // One card per module, in the training design's order.
  const titles = new Map(questionnaire.topics.map((topic) => [topic.slug, topic.title]));
  const modules = [];
  rows.forEach((row) => {
    if (modules.at(-1)?.slug !== row.slug) modules.push({ slug: row.slug, title: titles.get(row.slug) || row.slug, rows: [] });
    modules.at(-1).rows.push(row);
  });
  const goalOffered = questionnaire.tracks.some((track) => track.value === profile.goalTrack);
  const undecided = questionnaire.tracks.find((track) => track.undecided);

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-800">What is your main objective in joining ELEVATE?</legend>
        <div className="grid gap-2">
          {questionnaire.tracks.map((track) => (
            <OptionCard
              key={track.value}
              name="goalTrack"
              checked={!profile.otherGoal && profile.goalTrack === track.value}
              onChange={() => updateProfile({ goalTrack: track.value, otherGoal: false })}
            >
              {track.label}
            </OptionCard>
          ))}
          {undecided && (
            <OptionCard
              name="goalTrack"
              checked={profile.otherGoal}
              onChange={() => updateProfile({ goalTrack: undecided.value, otherGoal: true })}
            >
              Specific objective
            </OptionCard>
          )}
          {undecided && profile.otherGoal && (
            <input
              type="text"
              value={profile.goalOther}
              onChange={(event) => updateProfile({ goalOther: event.target.value })}
              maxLength={GOAL_OTHER_MAX}
              placeholder="Type your specific objective"
              aria-label="Your specific objective"
              autoFocus
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-800">Have you used a desktop or laptop computer before?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <OptionCard name="usedComputer" checked={profile.usedComputer === true} onChange={() => updateProfile({ usedComputer: true })}>Yes</OptionCard>
          <OptionCard name="usedComputer" checked={profile.usedComputer === false} onChange={() => updateProfile({ usedComputer: false })}>No</OptionCard>
        </div>
      </fieldset>

      <section>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Pre-assessment: {plural(modules.length, 'module')}</h3>
          {goalOffered && <span className="text-xs text-slate-500">{answeredCount} of {rows.length} answered</span>}
        </div>
        {!goalOffered && (
          <p className="rounded-xl border border-dashed border-stone-300 px-3 py-4 text-sm text-slate-500">Choose your main objective above, and the skills it needs show here.</p>
        )}
        <div className="space-y-4">
          {modules.map((module, moduleIndex) => {
            const open = isOpen(module.slug);
            const answered = module.rows.filter((row) => ratings[rowKey(row)] !== undefined).length;
            const done = answered === module.rows.length;
            return (
              <section key={module.slug} className="rounded-2xl border border-stone-200 bg-white">
                <h4>
                  <button
                    type="button"
                    onClick={() => toggle(module.slug)}
                    aria-expanded={open}
                    aria-controls={`module-${module.slug}`}
                    className="flex w-full items-center gap-3 rounded-2xl px-5 py-4 text-left hover:bg-stone-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Module {moduleIndex + 1} of {modules.length}</span>
                      <span className="block text-lg font-extrabold text-brand-800">{module.title}</span>
                    </span>
                    <span className={`shrink-0 text-xs font-semibold ${done ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {done ? '✓ Done' : `${answered} of ${module.rows.length}`}
                    </span>
                    <span className="shrink-0 text-sm text-slate-400" aria-hidden="true">{open ? '▾' : '▸'}</span>
                  </button>
                </h4>
                <div id={`module-${module.slug}`} hidden={!open} className="px-5 pb-2">
                  <p className="mb-2 text-sm text-slate-600">How well can you do each of these?</p>
                  {module.rows.map((row, index) => (
                    <TaskRow
                      key={rowKey(row)}
                      id={rowKey(row)}
                      number={index + 1}
                      prompt={row.prompt}
                      criteria={row.criteria}
                      value={ratings[rowKey(row)]}
                      scale={questionnaire.ratingScale}
                      missing={missingRow === rowKey(row)}
                      onChange={(value) => rate(rowKey(row), value)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </section>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 transition hover:bg-accent-550 disabled:opacity-50"
      >
        {saving ? 'Finding your topics…' : 'See my topics'}
      </button>
    </form>
  );
}
