import { useCallback, useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { SEX_LABELS, SPECIALIST_ROLE_LABELS, SPECIALIST_ROLE_OPTIONS } from '../../lib/profileLabels';
import { DetailPanel, formatDate } from './Directory';
import { useConfirm } from '../../context/ConfirmContext';

// How specialists join: the admin (project leader) invites them with a
// one-time sign-up link, or adds their account directly. The admin also edits
// a specialist's name, email, contact number, gender and role.

const input = 'mt-1 block w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200';
const primary = 'rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:opacity-50';
const secondary = 'rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-stone-50';

export const inviteLink = (token) => `${window.location.origin}/signup?invite=${encodeURIComponent(token)}`;

function CopyBox({ label, value }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 flex gap-2">
        <input readOnly value={value} onFocus={(event) => event.target.select()} className={`${input.replace('mt-1 ', '')} font-mono text-xs`} aria-label={label} />
        <button type="button" onClick={copy} className="shrink-0 rounded-lg border border-brand-600 bg-white px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  );
}

// mode: 'add' (create the account), 'invite' (make a sign-up link) or 'edit'.
export function SpecialistFormPanel({ mode, specialist, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    fullName: specialist?.full_name || '',
    email: specialist?.email || '',
    mobileNumber: specialist?.mobile_number || '',
    sex: specialist?.sex || '',
    role: specialist?.specialist_role || 'trainer',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null); // after add: { email, temporaryPassword }; after invite: { link, days }
  const update = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }));
  const invite = mode === 'invite';
  const title = { add: 'Add a specialist', invite: 'Invite a specialist', edit: `Edit ${specialist?.full_name || 'specialist'}` }[mode];

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = { ...form, sex: form.sex || null };
    try {
      if (mode === 'edit') {
        const response = await axiosClient.patch(`/admin/specialists/${specialist.id}`, body);
        onSaved(response.data.message);
        return;
      }
      if (invite) {
        const response = await axiosClient.post('/admin/specialist-invites', body);
        setResult({ link: inviteLink(response.data.data.token), days: response.data.data.days, message: response.data.message });
      } else {
        const response = await axiosClient.post('/admin/specialists', body);
        setResult({ ...response.data.data, message: response.data.message });
      }
      onSaved(null);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not save.');
    }
    setSaving(false);
  }

  if (result) {
    return (
      <DetailPanel open title={title} onClose={onClose}>
        <div className="space-y-4">
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.message}</p>
          {result.link && (
            <>
              <CopyBox label="Invite link" value={result.link} />
              <p className="text-sm text-slate-600">Send it by Messenger, SMS or email. It opens the sign-up form with their email filled in, and makes them a {SPECIALIST_ROLE_LABELS[form.role]}. This is the only time the link is shown.</p>
            </>
          )}
          {result.temporaryPassword && (
            <>
              <CopyBox label="Email" value={result.email} />
              <CopyBox label="Temporary password" value={result.temporaryPassword} />
              <p className="text-sm text-slate-600">Give these to {form.fullName} privately. This is the only time the password is shown. They can log in now and add the rest of their profile.</p>
            </>
          )}
          <button type="button" onClick={onClose} className={primary}>Done</button>
        </div>
      </DetailPanel>
    );
  }

  return (
    <DetailPanel open title={title} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {mode === 'add' && <p className="text-sm text-slate-600">Creates the account now. You get a temporary password to give them.</p>}
        {invite && <p className="text-sm text-slate-600">Makes a one-time sign-up link for this email address. They choose their own password.</p>}
        <label className="block text-sm font-medium text-slate-700">
          Name {invite && <span className="font-normal text-slate-500">(optional)</span>}
          <input value={form.fullName} onChange={update('fullName')} maxLength={150} required={!invite} autoComplete="off" className={input} autoFocus />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Email address
          <input type="email" value={form.email} onChange={update('email')} maxLength={190} required autoComplete="off" className={input} />
        </label>
        {!invite && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Contact no. <span className="font-normal text-slate-500">(optional)</span>
              <input type="tel" value={form.mobileNumber} onChange={update('mobileNumber')} maxLength={20} placeholder="09XX XXX XXXX" className={input} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Gender <span className="font-normal text-slate-500">(optional)</span>
              <select value={form.sex} onChange={update('sex')} className={input}>
                <option value="">Not given</option>
                {Object.entries(SEX_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        )}
        <label className="block text-sm font-medium text-slate-700">
          Role
          <select value={form.role} onChange={update('role')} className={input}>
            {SPECIALIST_ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 border-t border-stone-100 pt-4">
          <button type="submit" disabled={saving} className={primary}>
            {saving ? 'Saving…' : { add: 'Add specialist', invite: 'Make invite link', edit: 'Save changes' }[mode]}
          </button>
          <button type="button" onClick={onClose} className={secondary}>Cancel</button>
        </div>
      </form>
    </DetailPanel>
  );
}

// The invites: open ones (cancel them) and those used in the last 30 days.
export function InvitesPanel({ onClose, onInvite }) {
  const confirm = useConfirm();
  const [invites, setInvites] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axiosClient.get('/admin/specialist-invites')
      .then((response) => setInvites(response.data.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Unable to load the invites.'));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function cancel(invite) {
    if (!await confirm({ title: `Cancel the invite for ${invite.email}?`, message: 'Its link stops working. You can invite them again later.', confirmLabel: 'Cancel invite', danger: true })) return;
    try {
      await axiosClient.delete(`/admin/specialist-invites/${invite.id}`);
      load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not cancel the invite.');
    }
  }

  return (
    <DetailPanel open title="Specialist invites" onClose={onClose}>
      <div className="space-y-4">
        <button type="button" onClick={onInvite} className={primary}>+ Invite a specialist</button>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {invites && !invites.length && <p className="rounded-xl border border-dashed border-stone-300 p-4 text-sm text-slate-500">No invites yet.</p>}
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {(invites || []).map((invite) => (
            <li key={invite.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-800">{invite.fullName || invite.email}</span>
                <span className="block truncate text-xs text-slate-500">
                  {[invite.fullName && invite.email, SPECIALIST_ROLE_LABELS[invite.role]].filter(Boolean).join(' · ')}
                </span>
                <span className="block text-xs text-slate-500">
                  {invite.usedAt
                    ? `Joined ${formatDate(invite.usedAt)}${invite.usedBy ? ` as ${invite.usedBy}` : ''}`
                    : invite.expired ? `Expired ${formatDate(invite.expiresAt)}` : `Open until ${formatDate(invite.expiresAt)}`}
                </span>
              </span>
              {!invite.usedAt && <button type="button" onClick={() => cancel(invite)} className="shrink-0 text-xs font-semibold text-red-600 hover:underline">{invite.expired ? 'Remove' : 'Cancel'}</button>}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">A link is shown only when it&apos;s made. If one was lost, invite the same email again: the new link replaces the old one.</p>
      </div>
    </DetailPanel>
  );
}

// Switch someone between beneficiary and specialist. Making a specialist asks
// for their role; the server refuses while someone is mid-topic.
export function SwitchTypeButton({ person, to, onSwitched }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('trainer');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function send(body) {
    setSaving(true);
    setError('');
    try {
      const response = await axiosClient.patch(`/admin/users/${person.id}/user-type`, body);
      onSwitched(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not change the account.');
      setSaving(false);
    }
  }

  async function makeBeneficiary() {
    if (!await confirm({
      title: `Make ${person.name} a beneficiary?`,
      message: 'They lose the specialist dashboard and leave any phase they were assigned to. Their past modules and learners’ records are kept.',
      confirmLabel: 'Make beneficiary',
    })) return;
    send({ userType: 'beneficiary' });
  }

  if (to === 'beneficiary') {
    return (
      <>
        <button type="button" onClick={makeBeneficiary} disabled={saving} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-stone-50 disabled:opacity-50">Make beneficiary</button>
        {error && <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </>
    );
  }
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-stone-50">Make specialist</button>;
  }
  return (
    <div className="basis-full space-y-2 rounded-xl border border-brand-200 bg-brand-50/60 p-3">
      <p className="text-sm text-slate-700">Make {person.name} a specialist. Their applications and suggested topics are cancelled; finished topics and certificates stay.</p>
      <label className="block text-sm font-medium text-slate-700">
        Role
        <select value={role} onChange={(event) => setRole(event.target.value)} className={input}>
          {SPECIALIST_ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => send({ userType: 'specialist', role })} disabled={saving} className={primary}>{saving ? 'Saving…' : 'Make specialist'}</button>
        <button type="button" onClick={() => { setOpen(false); setError(''); }} className={secondary}>Cancel</button>
      </div>
    </div>
  );
}
