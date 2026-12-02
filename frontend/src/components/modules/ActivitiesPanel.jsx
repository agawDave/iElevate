import { useCallback, useEffect, useRef, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { DetailPanel } from '../admin/Directory';
import { ActivityFileLink, FilePicker } from './ActivityFiles';
import { ACTIVITY_FILE_HINT } from '../../lib/activityFiles';
import { SkeletonLines } from '../ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContext';

// file: a new file to upload; currentFile: the file the activity already has;
// removeFile: drop the current file when saving.
const EMPTY_FORM = { id: null, prompt: '', file: null, currentFile: null, removeFile: false };

// A specialist (or the admin building their module) writes the module's
// activities: what learners make and upload as their output, with an optional
// file to download first (a worksheet, a template). The specialist rates each
// output from the learner's row in Modules; rated outputs go to the learner's portfolio.
export default function ActivitiesPanel({ topicId, topicTitle = 'this topic', onClose, onChanged }) {
  const confirm = useConfirm();
  const [activities, setActivities] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const promptBox = useRef(null);

  const load = useCallback(async () => {
    try {
      const response = await axiosClient.get('/elevate/activities', { params: { moduleId: topicId } });
      setActivities(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load the activities.');
    }
  }, [topicId]);

  useEffect(() => { load(); }, [load]);

  const update = (changes) => setForm((previous) => ({ ...previous, ...changes }));

  function edit(activity) {
    setForm({ ...EMPTY_FORM, id: activity.id, prompt: activity.prompt, currentFile: activity.file });
    setFormError('');
    setNotice('');
    promptBox.current?.focus();
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    if (!form.prompt.trim()) { setFormError('Write what the learner should make and send.'); return; }
    setSaving(true);
    setError('');
    setFormError('');
    setNotice('');
    const body = new FormData();
    body.append('moduleId', topicId);
    body.append('prompt', form.prompt);
    if (form.file) body.append('file', form.file);
    else if (form.removeFile) body.append('removeFile', '1');
    try {
      const response = form.id
        ? await axiosClient.put(`/elevate/activities/${form.id}`, body)
        : await axiosClient.post('/elevate/activities', body);
      setNotice(response.data.message);
      setForm(EMPTY_FORM);
      await load();
      onChanged?.();
    } catch (requestError) {
      setFormError(requestError.response?.data?.message || 'Could not save the activity.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(activity) {
    const message = activity.submitted
      ? `${activity.submitted} output${activity.submitted === 1 ? '' : 's'} learners sent will be deleted too${activity.rated ? `, and ${activity.rated === 1 ? 'the rated one leaves its learner’s' : `the ${activity.rated} rated ones leave their learners’`} portfolio` : ''}.`
      : 'Your learners will no longer see it.';
    if (!await confirm({ title: 'Remove this activity?', message, confirmLabel: 'Remove', danger: true })) return;
    setError('');
    try {
      const response = await axiosClient.delete(`/elevate/activities/${activity.id}`);
      setNotice(response.data.message);
      if (form.id === activity.id) setForm(EMPTY_FORM);
      await load();
      onChanged?.();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not remove the activity.');
    }
  }

  const input = 'mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';
  const showCurrentFile = form.currentFile && !form.file && !form.removeFile;
  return (
    <DetailPanel open={Boolean(topicId)} title={`Activities · ${topicTitle}`} onClose={onClose}>
      <p className="mb-4 text-sm text-slate-600">
        With the materials, learners make something and upload it: a document, a spreadsheet, slides, a PDF or a photo of their work.
        You rate each output with a rubric and a comment from their row in Modules, and the rated output goes into their portfolio.
      </p>
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {!activities ? <SkeletonLines lines={5} label="Loading activities…" /> : (
        <ol className="mb-6 space-y-3">
          {activities.map((activity, index) => (
            <li key={activity.id} className={`rounded-xl border p-4 ${form.id === activity.id ? 'border-brand-400 ring-2 ring-brand-100' : 'border-stone-200'}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                  Activity {index + 1}{activity.submitted ? ` · ${activity.submitted} sent · ${activity.rated} rated` : ''}
                </p>
                <div className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => edit(activity)} className="rounded px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50">Edit</button>
                  <button type="button" onClick={() => remove(activity)} className="rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600">Remove</button>
                </div>
              </div>
              <p className="mt-1 whitespace-pre-line text-sm font-medium text-slate-900">{activity.prompt}</p>
              {activity.file && <div className="mt-2"><ActivityFileLink kind="task" id={activity.id} file={activity.file} note="learners download this" /></div>}
            </li>
          ))}
          {!activities.length && <li className="rounded-xl border border-dashed border-stone-300 p-4 text-sm text-slate-500">No activities yet. Add the first one below.</li>}
        </ol>
      )}

      <form onSubmit={save} className="rounded-xl border border-stone-200 bg-stone-50 p-4">
        <p className="mb-3 font-semibold text-slate-900">{form.id ? 'Edit activity' : 'Add an activity'}</p>
        <label className="block text-sm font-medium text-slate-700">
          What should the learner make and upload?
          <textarea
            ref={promptBox}
            value={form.prompt}
            onChange={(event) => update({ prompt: event.target.value })}
            rows={3}
            maxLength={1000}
            placeholder="e.g. Make your weekly budget in Google Sheets using the template, then upload it."
            className={input}
          />
        </label>
        <div className="mt-3">
          <p className="text-sm font-medium text-slate-700">File to download first <span className="font-normal text-slate-500">(optional: a worksheet or template)</span></p>
          {showCurrentFile && (
            <div className="mb-2 mt-1">
              <ActivityFileLink kind="task" id={form.id} file={form.currentFile} note="current file" />
              <button type="button" onClick={() => update({ removeFile: true })} className="mt-1 text-xs font-medium text-slate-500 hover:text-red-600">Remove this file</button>
            </div>
          )}
          {form.removeFile && !form.file && (
            <p className="mb-2 mt-1 text-xs text-slate-600">
              The file will be removed when you save. <button type="button" onClick={() => update({ removeFile: false })} className="font-medium text-brand-600 hover:underline">Keep it</button>
            </p>
          )}
          <div className="mt-1">
            <FilePicker
              file={form.file}
              onChange={(file) => update({ file })}
              buttonText={showCurrentFile ? 'Replace file' : 'Choose file'}
              hint={ACTIVITY_FILE_HINT}
            />
          </div>
        </div>
        {formError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        <div className="mt-4 flex gap-2">
          <button type="submit" disabled={saving || !form.prompt.trim()} className="rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-40">
            {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add activity'}
          </button>
          {form.id && <button type="button" onClick={() => { setForm(EMPTY_FORM); setFormError(''); }} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50">Cancel</button>}
        </div>
      </form>
    </DetailPanel>
  );
}
