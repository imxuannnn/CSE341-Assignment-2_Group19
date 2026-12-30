import { useState, type FormEvent } from 'react';
import { CheckCircle2, Search, Trash2, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AccountStatus, StaffUser } from '../types.ts';

interface UserManagementPageProps {
  token: string;
  currentUserId: string;
  staffUsers: StaffUser[];
  onRefresh: () => Promise<void>;
}

export function UserManagementPage({
  token,
  currentUserId,
  staffUsers,
  onRefresh,
}: UserManagementPageProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'Administrator' | 'Teacher'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [formName, setFormName] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formRole, setFormRole] = useState<'Administrator' | 'Teacher'>('Teacher');
  const [formPassword, setFormPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<StaffUser | null>(null);

  const filtered = staffUsers.filter((u) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q ||
      u.name.toLowerCase().includes(q) ||
      (u.displayName || '').toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q);
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
    return matchesQ && matchesRole && matchesStatus;
  });

  const openAdd = () => {
    setEditingUser(null);
    setFormName('');
    setFormDisplayName('');
    setFormEmail('');
    setFormRole('Teacher');
    setFormPassword('');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (user: StaffUser) => {
    setEditingUser(user);
    setFormName(user.name);
    setFormDisplayName(user.displayName || '');
    setFormEmail(user.email);
    setFormRole(user.role);
    setFormPassword('');
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (editingUser && formPassword && formPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    setSaving(true);
    try {
      if (editingUser) {
        await apiFetch(
          `/api/admin/users/${editingUser.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: formName.trim(),
              displayName: formDisplayName.trim(),
              email: formEmail.trim(),
              role: formRole,
              ...(formPassword.trim() ? { password: formPassword } : {}),
            }),
          },
          token,
        );
        setToast(`${formName.trim()} updated successfully.`);
      } else {
        await apiFetch(
          '/api/admin/users',
          {
            method: 'POST',
            body: JSON.stringify({
              name: formName.trim(),
              displayName: formDisplayName.trim(),
              email: formEmail.trim(),
              role: formRole,
              password: formPassword,
            }),
          },
          token,
        );
        setToast(`${formName.trim()} added successfully.`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save user.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (user: StaffUser) => {
    setError('');
    const nextStatus: AccountStatus = user.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await apiFetch(
        `/api/admin/users/${user.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
        token,
      );
      setToast(`${user.name} is now ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    try {
      await apiFetch(
        `/api/admin/users/${deleteTarget.id}`,
        { method: 'DELETE' },
        token,
      );
      setToast(`${deleteTarget.name} has been removed.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm cursor-pointer"
        >
          <UserPlus className="w-5 h-5" aria-hidden="true" />
          <span>Add User</span>
        </button>
      </div>

      {toast ? (
        <div
          role="status"
          className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="font-body text-sm">{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast('')}
            aria-label="Dismiss"
            className="w-8 h-8 rounded-full hover:bg-surface-container-lowest/40 inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      {error && !modalOpen ? (
        <div role="alert" className="p-4 rounded-2xl bg-error-container text-on-error-container text-sm">
          {error}
        </div>
      ) : null}

      {/* Search & Filters */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-4 flex flex-col md:flex-row items-stretch md:items-center gap-4">
        <div className="relative flex-1 flex items-center">
          <Search
            className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email..."
            className="w-full min-h-[44px] pl-11 pr-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | 'Administrator' | 'Teacher')}
            className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface"
          >
            <option value="all">All Roles</option>
            <option value="Administrator">Administrator</option>
            <option value="Teacher">Teacher</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
            className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Pending">Pending</option>
          </select>
        </div>
      </div>

      {/* User Table */}
      <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                User Name
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Email Address
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Role
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Status
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Registered
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center font-body text-base text-on-surface-variant">
                  No matching staff users found.
                </td>
              </tr>
            ) : (
              filtered.map((user) => (
                <tr key={user.id} className="hover:bg-surface-container-low/50">
                  <td className="px-6 py-4 font-headline font-bold text-sm text-on-surface">
                    {user.displayName || user.name}
                    {user.id === currentUserId ? (
                      <span className="ml-2 text-xs font-body font-normal text-primary">
                        (You)
                      </span>
                    ) : null}
                  </td>
                  <td className="px-6 py-4 font-body text-sm text-on-surface-variant">
                    <div>{user.email}</div>
                    {user.personalEmail ? (
                      <div className="text-xs text-primary">Personal: {user.personalEmail}</div>
                    ) : null}
                  </td>
                  <td className="px-6 py-4 font-body text-sm text-on-surface">
                    {user.role}
                  </td>
                  <td className="px-6 py-4 font-body text-sm font-semibold">
                    <span
                      className={
                        user.status === 'Active'
                          ? 'text-success'
                          : user.status === 'Pending'
                            ? 'text-warning'
                            : 'text-on-surface-variant'
                      }
                    >
                      {user.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 font-mono text-xs text-on-surface-variant tabular-nums">
                    {user.registeredAt}
                  </td>
                  <td className="px-6 py-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(user)}
                        className="px-3 py-1.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
                      >
                        Edit
                      </button>
                      {user.id !== currentUserId ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(user)}
                            className="px-3 py-1.5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-xs hover:bg-surface-container-high cursor-pointer"
                          >
                            {user.status === 'Active' ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(user)}
                            aria-label={`Delete ${user.name}`}
                            className="w-8 h-8 rounded-full text-error hover:bg-error-container inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit User Modal */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface">
            <header className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="font-headline font-bold text-xl text-on-surface">
                  {editingUser ? 'Edit User' : 'Add New User'}
                </h2>
                <p className="font-body text-sm text-on-surface-variant">
                  Assign account details and role.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            {error ? (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-error-container text-on-error-container text-sm">
                {error}
              </div>
            ) : null}

            <form onSubmit={handleSave} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1">
                <span className="font-body font-semibold text-sm">Full name</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-body font-semibold text-sm">Display name</span>
                <input
                  type="text"
                  value={formDisplayName}
                  onChange={(e) => setFormDisplayName(e.target.value)}
                  placeholder="e.g. Cikgu Ali"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-body font-semibold text-sm">Email address</span>
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-body font-semibold text-sm">Role</span>
                <select
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as 'Administrator' | 'Teacher')}
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                >
                  <option value="Teacher">Teacher</option>
                  <option value="Administrator">Administrator</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-body font-semibold text-sm">
                  {editingUser ? 'New Password (leave blank to keep current)' : 'Password (min. 8 characters)'}
                </span>
                <input
                  type="password"
                  required={!editingUser}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={editingUser ? 'Optional reset' : 'Minimum 8 characters'}
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>

              <footer className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save User'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Confirmation Modal */}
      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface">
            <h2 className="font-headline font-bold text-xl mb-2">Delete account?</h2>
            <p className="font-body text-base text-on-surface-variant mb-6">
              Are you sure you want to permanently delete {deleteTarget.name}&apos;s account? This action cannot be undone.
            </p>
            <footer className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] px-5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="min-h-[44px] px-6 rounded-full bg-error text-on-error font-headline font-bold text-sm cursor-pointer"
              >
                Delete Account
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
