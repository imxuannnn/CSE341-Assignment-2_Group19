import { useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Pencil, Trash2, Users, X } from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import type { Classroom, StaffUser, StudentProfile } from '../types.ts';

interface ClassManagementPageProps {
  token: string;
  role: 'Administrator' | 'Teacher';
  classes: Classroom[];
  staffUsers: StaffUser[];
  students: StudentProfile[];
  onRefresh: () => Promise<void>;
}

export function ClassManagementPage({
  token,
  role,
  classes,
  staffUsers,
  students,
  onRefresh,
}: ClassManagementPageProps) {
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<Classroom | null>(null);
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formType, setFormType] = useState('');
  const [formTeacherId, setFormTeacherId] = useState('');
  const [saving, setSaving] = useState(false);

  const [membersTarget, setMembersTarget] = useState<Classroom | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const teachers = staffUsers.filter((u) => u.role === 'Teacher' && u.status === 'Active');
  const teacherMap = new Map(staffUsers.map((u) => [u.id, u.displayName || u.name]));

  const openCreate = () => {
    setEditingClass(null);
    setFormName('');
    setFormCode('');
    setFormType('');
    setFormTeacherId('');
    setError('');
    setClassModalOpen(true);
  };

  const openEdit = (cls: Classroom) => {
    setEditingClass(cls);
    setFormName(cls.name);
    setFormCode(cls.classCode);
    setFormType(cls.classType || '');
    setFormTeacherId(cls.teacherId);
    setError('');
    setClassModalOpen(true);
  };

  const openMembers = (cls: Classroom) => {
    setMembersTarget(cls);
    const current = students.filter((s) => s.classId === cls.id).map((s) => s.id);
    setSelectedStudentIds(current);
    setError('');
  };

  const handleSaveClass = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (editingClass) {
        await apiFetch(
          `/api/staff/classes/${editingClass.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: formName.trim(),
              classCode: formCode.trim(),
              classType: formType.trim(),
              teacherId: formTeacherId,
            }),
          },
          token,
        );
        setToast(`Classroom "${formName.trim()}" updated.`);
      } else {
        await apiFetch(
          '/api/staff/classes',
          {
            method: 'POST',
            body: JSON.stringify({
              name: formName.trim(),
              classCode: formCode.trim(),
              classType: formType.trim(),
              teacherId: formTeacherId,
            }),
          },
          token,
        );
        setToast(`Classroom "${formName.trim()}" created.`);
      }
      setClassModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save class.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMembers = async () => {
    if (!membersTarget) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch(
        `/api/staff/classes/${membersTarget.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ memberStudentIds: selectedStudentIds }),
        },
        token,
      );
      setToast(`Updated class members for ${membersTarget.name}.`);
      setMembersTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update members.');
    } finally {
      setSaving(false);
    }
  };

  const toggleMember = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleDeleteClass = async (cls: Classroom) => {
    const enrolledCount = students.filter((s) => s.classId === cls.id).length;
    const msg =
      enrolledCount > 0
        ? `Delete "${cls.name}" (${cls.classCode})? Its ${enrolledCount} enrolled student${enrolledCount === 1 ? '' : 's'} will become unassigned.`
        : `Delete "${cls.name}" (${cls.classCode})?`;
    if (!window.confirm(msg)) return;
    setError('');
    try {
      await apiFetch(`/api/staff/classes/${cls.id}`, { method: 'DELETE' }, token);
      setToast(`Classroom "${cls.name}" deleted.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete class.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm cursor-pointer"
        >
          <Building2 className="w-5 h-5" aria-hidden="true" />
          <span>Create Class</span>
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

      {error && !classModalOpen ? (
        <div role="alert" className="p-4 rounded-2xl bg-error-container text-on-error-container text-sm">
          {error}
        </div>
      ) : null}

      {classes.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center flex flex-col items-center gap-3 shadow-sm">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
            <Users className="w-6 h-6" aria-hidden="true" />
          </span>
          <p className="font-headline font-bold text-lg text-on-surface">No classes created yet</p>
          <p className="font-body text-sm text-on-surface-variant">
            Click Create Class to add your first classroom.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
          {classes.map((cls) => {
            const members = students.filter((s) => s.classId === cls.id);
            const teacherName = teacherMap.get(cls.teacherId) || 'Unassigned';
            return (
              <article
                key={cls.id}
                className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-5"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-primary font-semibold">
                        {cls.classCode}
                      </p>
                      <h2 className="font-headline font-bold text-xl text-on-surface">
                        {cls.name}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(cls)}
                        aria-label={`Edit ${cls.name}`}
                        className="w-9 h-9 rounded-full bg-surface-container-low hover:bg-primary-container text-on-surface inline-flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {role === 'Administrator' ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteClass(cls)}
                          aria-label={`Delete ${cls.name}`}
                          className="w-9 h-9 rounded-full bg-error-container hover:opacity-90 text-on-error-container inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="text-sm text-on-surface-variant flex flex-col gap-1">
                    {cls.classType ? (
                      <p>
                        Type:{' '}
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-xs font-semibold">
                          {cls.classType}
                        </span>
                      </p>
                    ) : null}
                    <p>
                      Teacher: <span className="font-semibold text-on-surface">{teacherName}</span>
                    </p>
                    <p className="tabular-nums">
                      Enrolled:{' '}
                      <span className="font-semibold text-on-surface">
                        {members.length} {members.length === 1 ? 'student' : 'students'}
                      </span>
                    </p>
                  </div>

                  {members.length > 0 ? (
                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                      {members.slice(0, 4).map((m) => (
                        <AvatarImage key={m.id} avatar={m.avatar} alt={m.name} sizeClass="w-8 h-8" />
                      ))}
                      {members.length > 4 ? (
                        <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
                          +{members.length - 4} more
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="pt-2 border-t border-outline-variant flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => openMembers(cls)}
                    className="min-h-[40px] px-4 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
                  >
                    Manage Members
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create/Edit Class Modal */}
      {classModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface">
            <header className="flex items-start justify-between mb-4">
              <h2 className="font-headline font-bold text-xl">
                {editingClass ? 'Edit Class' : 'Create Class'}
              </h2>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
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

            <form onSubmit={handleSaveClass} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Class Name</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Class A1"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Class ID</span>
                <input
                  type="text"
                  required
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="e.g. CLS-003"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant font-mono"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Class Type / Focus (optional)</span>
                <input
                  type="text"
                  list="class-type-suggestions"
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  placeholder="e.g. Speech Support, Early Articulation, Mixed Ability"
                  className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                />
                <datalist id="class-type-suggestions">
                  <option value="Early Articulation" />
                  <option value="Speech Support" />
                  <option value="Phoneme Focus" />
                  <option value="Mixed Ability" />
                  <option value="Individual Therapy" />
                </datalist>
              </label>
              {role === 'Administrator' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-semibold">Assign Teacher</span>
                  <select
                    value={formTeacherId}
                    onChange={(e) => setFormTeacherId(e.target.value)}
                    className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                  >
                    <option value="">Select a teacher</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <footer className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="min-h-[44px] px-5 rounded-full bg-surface-container-low font-headline font-bold text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Class'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      ) : null}

      {/* Manage Class Members Modal */}
      {membersTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-lg w-full text-on-surface">
            <header className="flex items-start justify-between mb-4">
              <div>
                <h2 className="font-headline font-bold text-xl">{membersTarget.name} Members</h2>
                <p className="font-body text-sm text-on-surface-variant">
                  Add or remove students from this class.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMembersTarget(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto mb-6">
              {students.length === 0 ? (
                <p className="font-body text-sm text-on-surface-variant p-2">
                  No students available to assign yet.
                </p>
              ) : (
                students.map((stu) => {
                  const checked = selectedStudentIds.includes(stu.id);
                  return (
                    <label
                      key={stu.id}
                      className={`flex items-center justify-between p-3 rounded-2xl border cursor-pointer ${
                        checked
                          ? 'border-primary bg-primary-container/25'
                          : 'border-outline-variant bg-surface-container-low/40'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <AvatarImage avatar={stu.avatar} alt={stu.name} sizeClass="w-9 h-9" />
                        <div>
                          <p className="font-headline font-bold text-sm text-on-surface">
                            {stu.name}
                          </p>
                          <p className="font-mono text-xs text-on-surface-variant">
                            {stu.studentId}
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMember(stu.id)}
                        className="w-5 h-5 rounded text-primary focus:ring-primary"
                      />
                    </label>
                  );
                })
              )}
            </div>

            <footer className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setMembersTarget(null)}
                className="min-h-[44px] px-5 rounded-full bg-surface-container-low font-headline font-bold text-sm cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveMembers}
                className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
              >
                {saving ? 'Updating...' : 'Update Members'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
