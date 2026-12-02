import { useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { ActivityFileLink, FilePicker } from './ActivityFiles';
import { RubricSummary } from './Rubric';
import { ACTIVITY_FILE_HINT } from '../../lib/activityFiles';
import { formatDay } from '../../lib/sessions';

// Sending (or replacing) the output for one activity.
function SendOutput({ activityId, replacing, onSent }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    if (!file) return;
    setBusy(true);
    setError('');
    const body = new FormData();
    body.append('file', file);
    try {
      const response = await axiosClient.post(`/elevate/activities/${activityId}/output`, body);
      setFile(null);
      onSent(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not send your output.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-dashed border-stone-300 bg-stone-50/60 p-3">
      <p className="mb-2 text-sm font-medium text-slate-700">{replacing ? 'Send a new version' : 'Your output'}</p>
      <FilePicker file={file} onChange={setFile} buttonText={file ? 'Choose another file' : 'Choose file'} hint={ACTIVITY_FILE_HINT} />
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {file && (
        <button type="button" onClick={send} disabled={busy} className="mt-3 rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50">
          {busy ? 'Sending…' : replacing ? 'Send new version' : 'Send output'}
        </button>
      )}
    </div>
  );
}

// The module's activities on the learner's materials step: what to make, the
// file to download first, and their output. A rated output shows its rubric
// and comment, and it's in their portfolio.
export default function LearnerActivities({ activities, firstName, completed, onChange }) {
  const [notice, setNotice] = useState('');
  if (!activities?.length) return null;
  const rated = activities.filter((activity) => activity.output?.ratedAt).length;
  const sent = activities.filter((activity) => activity.output).length;

  async function sentOne(message) {
    setNotice(message);
    await onChange();
  }

  return (
    <section className="mt-6 border-t border-stone-100 pt-5" aria-labelledby="activities-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="activities-heading" className="text-base font-semibold text-slate-900">Activities</h4>
        <p className="text-xs text-slate-500">{sent} of {activities.length} sent · {rated} rated</p>
      </div>
      <p className="mt-0.5 text-sm text-slate-600">
        Make each one and upload your output. {firstName} rates it, and rated outputs go into your <Link to="/portfolio" className="font-medium text-brand-600 hover:underline">portfolio</Link>.
      </p>
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      <ol className="mt-3 space-y-3">
        {activities.map((activity, index) => {
          const { output } = activity;
          const isRated = Boolean(output?.ratedAt);
          return (
            <li key={activity.id} className="rounded-xl border border-stone-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Activity {index + 1}</p>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                  isRated ? 'bg-emerald-50 text-emerald-700' : output ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-slate-500'
                }`}
                >
                  {isRated ? 'Rated' : output ? 'Waiting for rating' : 'Not sent'}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-line text-sm font-medium text-slate-900">{activity.prompt}</p>
              {activity.file && <div className="mt-2"><ActivityFileLink kind="task" id={activity.id} file={activity.file} note={`from ${firstName}`} /></div>}

              {output && (
                <div className="mt-3">
                  <ActivityFileLink kind="answer" id={output.id} file={output.file} note={`you sent it ${formatDay(output.submittedAt)}`} />
                </div>
              )}
              {isRated && (
                <div className="mt-3 rounded-lg bg-emerald-50/60 px-3 py-2">
                  <RubricSummary rubric={output.rubric} />
                  {output.feedback && <p className="mt-1 whitespace-pre-line text-sm text-slate-800"><span className="font-semibold">{firstName}:</span> {output.feedback}</p>}
                  <p className="mt-1 text-xs text-emerald-800">
                    {activity.hidden ? 'You hid it from your portfolio.' : 'It’s in your portfolio.'} <Link to="/portfolio" className="font-medium underline">Open portfolio</Link>
                  </p>
                </div>
              )}
              {!completed && !isRated && <SendOutput activityId={activity.id} replacing={Boolean(output)} onSent={sentOne} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
