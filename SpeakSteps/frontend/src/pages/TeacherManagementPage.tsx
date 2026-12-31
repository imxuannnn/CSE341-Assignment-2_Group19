import { useState, type FormEvent } from 'react';
import { CheckCircle2, Search, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Classroom, StaffUser } from '../types.ts';

interface TeacherManagementPageProps {
  token: string;
  staffUsers: StaffUser[];
  classes: Classroom[];
  onRefresh: () => Promise<void>;
}

export function TeacherManagementPage({
  token,
  staffUsers,
  classes,
  onRefresh,
}: TeacherManagementPageProps) {
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<StaffUser | null>(null);
  const [formName, setFormName] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formClassIds, setFormClassIds] = useState<string[]>([]);
  const [formPassword, setFormPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const teachers = staffUsers.filter((u) => u.role === 'Teacher');
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const filtered = teachers.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const assignedNames = t.assignedClassIds
      .map((id) => classMap.get(id) || '')
      .join(' ')
      .toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      (t.displayName || '').toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q) ||
      assignedNames.includes(q)
    );
  });

  const openAdd = () => {
    setEditingTeacher(null);
    setFormName('');
    setFormDisplayName('');
    setFormEmail('');
    setFormClassIds([]);
    setFormPassword('');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (teacher: StaffUser) => {
    setEditingTeacher(teacher);
    setFormName(teacher.name);
    setFormDisplayName(teacher.displayName || '');
    setFormEmail(teacher.email);
    setFormClassIds([...teacher.assignedClassIds]);
    setFormPassword('');
    setError('');
    setModalOpen(true);
  };

  const toggleClassId = (id: string) => {
    setFormClassIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleApprove = async (teacher: StaffUser) => {
    try {
      await apiFetch(
        `/api/admin/users/${teacher.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'Active' }),
        },
        token,
      );
      setToast(`${teacher.name} has been approved and granted Teacher Dashboard access.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve teacher.');
    }
  };

  const handleReject = async (teacher: StaffUser) => {
    try {
      await apiFetch(`/api/admin/users/${teacher.id}`, { method: 'DELETE' }, token);
      setToast(`${teacher.name}'s registration was rejected.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject teacher.');
    }
  };

  const handleToggle = async (teacher: StaffUser) => {
    const nextStatus = teacher.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await apiFetch(
        `/api/admin/users/${teacher.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
        token,
      );
      setToast(`${teacher.name} is now ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update teacher.');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const assignedClassIds = formClassIds;
      if (editingTeacher) {
        await apiFetch(
          `/api/admin/users/${editingTeacher.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: formName.trim(),
              displayName: formDisplayName.trim(),
              email: formEmail.trim(),
              assignedClassIds,
              ...(formPassword.trim() ? { password: formPassword } : {}),
            }),
          },
          token,
        );
      } else {
        await apiFetch(
          '/api/admin/users',
          {
            method: 'POST',
            body: JSON.stringify({
              name: formName.trim(),
              displayName: formDisplayName.trim(),
              email: formEmail.trim(),
              role: 'Teacher',
              assignedClassIds,
              password: formPassword,
            }),
          },
          token,
        );
      }
      setModalOpen(false);
      setToast('Teacher profile saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save teacher.');
    } finally {
      setSaving(false);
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
          <span>Add Teacher</span>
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
            className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer"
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

      {/* Search */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-4 flex items-center">
        <div className="relative flex-1 flex items-center">
          <Search
            className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search teachers by name, email, or class..."
            className="w-full min-h-[44px] pl-11 pr-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
          />
        </div>
      </div>

      {/* Teacher Table */}
      <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Teacher Name
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Email Address
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Assigned Classes
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Account Status
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center font-body text-base text-on-surface-variant">
                  No teachers registered yet.
                </td>
              </tr>
            ) : (
              filtered.map((teacher) => {
                const classLabels = teacher.assignedClassIds
                  .map((id) => classMap.get(id))
                  .filter(Boolean);
                return (
                  <tr
                    key={teacher.id}
                    className={
                      teacher.status === 'Pending'
                        ? 'bg-warning-container/25 hover:bg-warning-container/35'
                        : 'hover:bg-surface-container-low/50'
                    }
                  >
                    <td className="px-6 py-4 font-headline font-bold text-sm text-on-surface">
                      {teacher.displayName || teacher.name}
                    </td>
                    <td className="px-6 py-4 font-body text-sm text-on-surface-variant">
                      {teacher.email}
                    </td>
                    <td className="px-6 py-4 font-body text-sm text-on-surface">
                      {classLabels.length > 0 ? classLabels.join(', ') : 'Unassigned'}
                    </td>
                    <td className="px-6 py-4 font-body text-sm font-semibold">
                      <span
                        className={
                          teacher.status === 'Active'
                            ? 'text-success'
                            : teacher.status === 'Pending'
                              ? 'text-warning'
                              : 'text-on-surface-variant'
                        }
                      >
                        {teacher.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {teacher.status === 'Pending' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApprove(teacher)}
                              className="px-4 py-1.5 rounded-full bg-success text-on-success font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(teacher)}
                              className="px-4 py-1.5 rounded-full bg-error-container text-on-error-container font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(teacher)}
                              className="px-4 py-1.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
                            >
                              Edit Teacher
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggle(teacher)}
                              className="px-4 py-1.5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-xs hover:bg-surface-container-high cursor-pointer"
                            >
                              {teacher.status === 'Active' ? 'Deactivate' : 'Activate'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Teacher Modal */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface">
            <header className="flex items-start justify-between mb-4">
              <h2 className="font-headline font-bold text-xl text-on-surface">
                {editingTeacher ? 'Edit Teacher' : 'Teacher Details'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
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
                <span className="text-sm font-semibold">Full name</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Enter full name"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Display name</span>
                <input
                  type="text"
                  value={formDisplayName}
                  onChange={(e) => setFormDisplayName(e.target.value)}
                  placeholder="e.g. Cikgu Ali"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Email address</span>
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="teacher@ppdk.usm.my"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <fieldset className="flex flex-col gap-1.5">
                <legend className="text-sm font-semibold">Assigned Classes</legend>
                {classes.length === 0 ? (
                  <p className="text-xs text-on-surface-variant">No classes created yet.</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto rounded-xl border border-outline-variant p-2 flex flex-col gap-1.5">
                    {classes.map((cls) => {
                      const checked = formClassIds.includes(cls.id);
                      return (
                        <label
                          key={cls.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-surface-container-low cursor-pointer text-sm"
                        >
                          <span>
                            {cls.name} <span className="font-mono text-xs text-on-surface-variant">({cls.classCode})</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleClassId(cls.id)}
                            className="w-4 h-4 rounded text-primary"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">
                  {editingTeacher ? 'Reset Password (optional)' : 'Initial Password (min. 8 chars)'}
                </span>
                <input
                  type="password"
                  required={!editingTeacher}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={editingTeacher ? 'Leave blank to keep existing' : 'Minimum 8 characters'}
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <footer className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-5 rounded-full bg-surface-container-low font-headline font-bold text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Teacher'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
