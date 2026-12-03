import { useState } from 'react';
import AppLayout from '../../components/layout/AppLayout';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { CopyBox } from '../../components/admin/SpecialistAccounts';
import {
  AdminHeader,
  DateCell,
  DirectoryTable,
  FilterSelect,
  HeaderTabs,
  Pagination,
  PersonCell,
  SearchBox,
  STATUS_FILTER,
  StatusBadge,
  clearButtonClass,
  formatDate,
  useDirectory,
} from '../../components/admin/Directory';

const TYPE_LABELS = { beneficiary: 'Beneficiary', specialist: 'Specialist' };

function accountType(row) {
  if (['admin', 'moderator'].includes(row.role)) return row.role === 'admin' ? 'Admin' : 'Moderator';
  return TYPE_LABELS[row.user_type] || row.user_type || '—';
}

export default function AdminUsers() {
  const confirm = useConfirm();
  const { user } = useAuth();
  const { rows, pagination, extra, loading, error, params, setParam, clearAll, reload } = useDirectory('/admin/users', { sort: 'newest' });
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');
  const [newPassword, setNewPassword] = useState(null); // after a reset: { name, email, password }, shown once
  const counts = extra.counts || {};
  const filtered = Object.keys(params).some((key) => !['sort', 'page', 'type'].includes(key));
  const actionButton = 'rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-50';

  async function run(account, request, fallbackNotice) {
    setBusyId(account.id);
    setNotice('');
    try {
      const response = await request();
      setNotice(response.data?.message || fallbackNotice);
      reload();
    } catch (requestError) {
      setNotice(requestError.response?.data?.message || 'Unable to update this account.');
    } finally {
      setBusyId(null);
    }
  }

  async function setStatus(account, status) {
    const verb = { suspended: 'Suspend', active: 'Activate' }[status];
    if (status !== 'active' && !await confirm({ title: `${verb} ${account.full_name}?`, message: 'They won’t be able to sign in until an admin activates them again.', confirmLabel: verb, danger: true })) return;
    run(account, () => axiosClient.patch(`/admin/users/${account.id}/status`, { status }), `${account.full_name} is now ${status}.`);
  }

  async function deleteAccount(account) {
    const specialistNote = account.user_type === 'specialist' && account.role === 'user'
      ? ' Their applicants and current learners go back to choosing another specialist.'
      : '';
    if (!await confirm({
      title: `Delete ${account.full_name}?`,
      message: `They can’t sign in and won’t appear in lists, matching or upcoming sessions, and ${account.email} can be used to sign up again. Their certificates, past sessions and test results stay in the reports.${specialistNote} You can restore the account from the Deleted filter.`,
      confirmLabel: 'Delete account',
      danger: true,
    })) return;
    run(account, () => axiosClient.delete(`/admin/users/${account.id}`), `${account.full_name}'s account was deleted.`);
  }

  async function restoreAccount(account) {
    if (!await confirm({ title: `Restore ${account.full_name}?`, message: `They can sign in again with ${account.email}. Sessions cancelled when the account was deleted stay cancelled.`, confirmLabel: 'Restore' })) return;
    run(account, () => axiosClient.post(`/admin/users/${account.id}/restore`), `${account.full_name}'s account was restored.`);
  }

  async function purgeAccount(account) {
    const what = account.user_type === 'specialist'
      ? 'their modules and materials, chats, sessions, and their learners’ test results and activity answers. Their learners go back to choosing a specialist; certificates they issued stay with the beneficiaries.'
      : 'their pre-assessment, topics, chats, sessions, test results, certificates, portfolio and uploaded files.';
    if (!await confirm({
      title: `Delete ${account.full_name} permanently?`,
      message: `This can’t be undone, and the account can’t be restored. Everything in it is erased: ${what}`,
      confirmLabel: 'Delete permanently',
      danger: true,
    })) return;
    run(account, () => axiosClient.delete(`/admin/users/${account.id}/permanent`), `${account.full_name}'s account was deleted permanently.`);
  }

  async function resetPassword(account) {
    if (!await confirm({ title: `Reset ${account.full_name}'s password?`, message: 'Their current password stops working. You get a temporary password to give them, and they can change it in their Profile.', confirmLabel: 'Reset password' })) return;
    setBusyId(account.id);
    setNotice('');
    setNewPassword(null);
    try {
      const response = await axiosClient.post(`/admin/users/${account.id}/reset-password`);
      setNewPassword({ name: account.full_name, email: account.email, password: response.data.data.temporaryPassword });
    } catch (requestError) {
      setNotice(requestError.response?.data?.message || 'Unable to reset this password.');
    } finally {
      setBusyId(null);
    }
  }

  const columns = [
    { key: 'name', label: 'Account', render: (row) => <PersonCell name={row.full_name} detail={row.email} avatar={row.avatar_url} note={String(row.id) === String(user?.id) ? '(you)' : ''} /> },
    { key: 'type', label: 'Type', render: accountType },
    // Only problems get a colored badge; "Active" stays quiet.
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        if (row.status === 'active') return <span className="text-xs text-slate-500">Active</span>;
        return (
          <>
            <StatusBadge status={row.status} />
            {row.status === 'deleted' && row.deleted_at && <span className="mt-0.5 block whitespace-nowrap text-xs text-slate-500">{formatDate(row.deleted_at)}</span>}
          </>
        );
      },
    },
    { key: 'joined', label: 'Joined', render: (row) => <DateCell value={row.created_at} /> },
    { key: 'last', label: 'Last login', render: (row) => <DateCell value={row.last_login_at} /> },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (row) => (String(row.id) === String(user?.id) ? <span className="text-xs text-slate-400">—</span> : (
        <span className="inline-flex flex-wrap justify-end gap-2">
          {row.status === 'deleted' && <button type="button" disabled={busyId === row.id} onClick={() => restoreAccount(row)} className={`${actionButton} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}>Restore</button>}
          {row.status === 'deleted' && <button type="button" disabled={busyId === row.id} onClick={() => purgeAccount(row)} className={`${actionButton} border-red-300 text-red-700 hover:bg-red-50`}>Delete permanently</button>}
          {row.status !== 'deleted' && <button type="button" disabled={busyId === row.id} onClick={() => resetPassword(row)} className={`${actionButton} border-stone-300 text-slate-700 hover:bg-stone-50`}>Reset password</button>}
          {row.status === 'active' && <button type="button" disabled={busyId === row.id} onClick={() => setStatus(row, 'suspended')} className={`${actionButton} border-amber-300 text-amber-800 hover:bg-amber-50`}>Suspend</button>}
          {row.status === 'suspended' && <button type="button" disabled={busyId === row.id} onClick={() => setStatus(row, 'active')} className={`${actionButton} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}>Activate</button>}
          {row.status !== 'deleted' && <button type="button" disabled={busyId === row.id} onClick={() => deleteAccount(row)} className={`${actionButton} border-red-300 text-red-700 hover:bg-red-50`}>Delete</button>}
        </span>
      )),
    },
  ];

  return (
    <AppLayout>
      <AdminHeader
        title="Manage users"
        tabs={(
          <HeaderTabs
            label="Account type"
            value={params.type}
            onChange={(value) => setParam('type', value)}
            tabs={[
              { value: '', label: 'All', count: counts.everyone },
              { value: 'beneficiary', label: 'Beneficiaries', count: counts.beneficiary },
              { value: 'specialist', label: 'Specialists', count: counts.specialist },
              { value: 'admin', label: 'Admin', count: counts.admin },
            ]}
          />
        )}
      >
        <SearchBox value={params.q} onChange={(value) => setParam('q', value)} placeholder="Name or email…" label="Search users" />
        <FilterSelect label="Status" value={params.status} onChange={(value) => setParam('status', value)} options={STATUS_FILTER} />
        <FilterSelect label="Sort" value={params.sort} onChange={(value) => setParam('sort', value)} options={[{ value: 'newest', label: 'Newest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'last_login', label: 'Recently active' }]} />
        {filtered && <button type="button" onClick={() => clearAll(['type'])} className={clearButtonClass}>Clear filters</button>}
      </AdminHeader>

      {notice && <p role="status" className="mb-4 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-slate-700">{notice}</p>}
      {newPassword && (
        <section role="status" className="mb-4 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-emerald-900"><span className="font-semibold">{newPassword.name}&apos;s password was reset.</span> Give them this temporary password privately. It&apos;s shown only this once, and they can change it in their Profile.</p>
            <button type="button" onClick={() => setNewPassword(null)} className="shrink-0 text-sm font-semibold text-emerald-800 hover:underline">Done</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <CopyBox label="Email" value={newPassword.email} />
            <CopyBox label="Temporary password" value={newPassword.password} />
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <DirectoryTable columns={columns} rows={rows} loading={loading} error={error} emptyText={filtered ? 'No accounts match these filters.' : 'No accounts yet.'} />
        <Pagination pagination={pagination} onPage={(page) => setParam('page', String(page))} noun="accounts" />
      </section>
    </AppLayout>
  );
}
