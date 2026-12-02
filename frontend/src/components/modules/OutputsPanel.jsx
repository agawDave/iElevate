import { useCallback, useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { DetailPanel } from '../admin/Directory';
import { ActivityFileLink } from './ActivityFiles';
import { EMPTY_RUBRIC, RubricInput, RubricSummary, rubricComplete } from './Rubric';
import { SkeletonLines } from '../ui/Skeleton';
import { formatDay } from '../../lib/sessions';

// Rating one output: the rubric (all three scores) and a comment.
function RateForm({ output, onRated, onCancel }) {
  const [rubric, setRubric] = useState(output.rubric || EMPTY_RUBRIC);
  const [feedback, setFeedback] = useState(output.feedback || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    if (!rubricComplete(rubric)) { setError('Score content, completeness and effort first.'); return; }
    setSaving(true);
    setError('');
    try {
      const response = await axiosClient.post(`/elevate/activities/outputs/${output.id}/rate`, { rubric, feedback });
      onRated(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save the rating.');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-3 rounded-lg border border-stone-200 bg-white p-3">
      <RubricInput value={rubric} onChange={setRubric} />
      <label className="mt-3 block text-xs font-medium text-slate-600">
        Comment <span className="font-normal text-slate-500">(what went well, what to improve)</span>
        <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={3} maxLength={2000} placeholder="Clear and complete. Next time, add…" className="mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
      </label>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={saving || !rubricComplete(rubric)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          {saving ? 'Saving…' : output.ratedAt ? 'Save rating' : 'Rate output'}
        </button>
        {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>}
      </div>
      <p className="mt-2 text-xs text-slate-500">Once rated, it goes into the learner&apos;s portfolio and they can no longer replace it.</p>
    </form>
  );
}

// A specialist opens one learner's outputs for a topic and rates them.
export default function OutputsPanel({ moduleId, beneficiaryId, moduleTitle, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/elevate/activities/outputs', { params: { moduleId, beneficiaryId } });
      setData(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the outputs.');
    }
  }, [moduleId, beneficiaryId]);

  useEffect(() => { load(); }, [load]);

  async function rated(message) {
    setEditing(null);
    setNotice(message);
    await load();
    onChanged?.();
  }

  const activities = data?.activities || [];
  const sent = activities.filter((activity) => activity.output).length;
  const toRate = activities.filter((activity) => activity.output && !activity.output.ratedAt).length;
  const firstName = data?.learnerName?.split(' ')[0] || 'They';

  return (
    <DetailPanel open title={data ? `${data.learnerName} · ${moduleTitle}` : 'Outputs'} onClose={onClose}>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!data && !error && <SkeletonLines lines={6} label="Loading their outputs…" />}
      {data && (
        <>
          <p className="mb-4 text-sm text-slate-600">
            {activities.length
              ? `${sent} of ${activities.length} sent${toRate ? ` · ${toRate} to rate` : sent ? ' · all rated' : ''}`
              : 'This module has no activities yet. Add them in your module, under Content → Activities.'}
          </p>
          {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
          <ol className="space-y-3">
            {activities.map((activity, index) => {
              const { output } = activity;
              const needsRating = output && !output.ratedAt;
              return (
                <li key={activity.id} className={`rounded-xl border p-4 ${needsRating ? 'border-amber-300 bg-amber-50/40' : 'border-stone-200'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Activity {index + 1}</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                      !output ? 'bg-stone-100 text-slate-500' : needsRating ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                    }`}
                    >
                      {!output ? 'Not sent' : needsRating ? 'To rate' : 'Rated'}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-sm font-medium text-slate-900">{activity.prompt}</p>
                  {output && (
                    <>
                      <div className="mt-2"><ActivityFileLink kind="answer" id={output.id} file={output.file} note={`sent ${formatDay(output.submittedAt)}`} /></div>
                      {output.ratedAt && editing !== activity.id ? (
                        <div className="mt-2 text-sm">
                          <RubricSummary rubric={output.rubric} />
                          {output.feedback && <p className="mt-0.5 whitespace-pre-line text-slate-700"><span className="font-semibold">Your comment:</span> {output.feedback}</p>}
                          <button type="button" onClick={() => setEditing(activity.id)} className="mt-1 text-xs font-medium text-brand-600 hover:underline">Change rating</button>
                        </div>
                      ) : (
                        <RateForm key={`${output.id}-${output.submittedAt}`} output={output} onRated={rated} onCancel={output.ratedAt ? () => setEditing(null) : null} />
                      )}
                    </>
                  )}
                  {!output && <p className="mt-2 text-xs text-slate-500">{firstName} hasn&apos;t sent an output yet.</p>}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </DetailPanel>
  );
}
