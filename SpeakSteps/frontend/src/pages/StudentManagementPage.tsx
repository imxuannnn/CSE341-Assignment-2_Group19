import { useState } from 'react';
import { Lock, Pencil, Play, Search, Trash2, UserPlus } from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import type { Classroom, StudentProfile } from '../types.ts';

interface StudentManagementPageProps {
  token: string;
  role: 'Administrator' | 'Teacher';
  students: StudentProfile[];
  classes: Classroom[];
  onAddStudent: () => void;
  onEditStudent: (student: StudentProfile) => void;
  onViewProfile: (student: StudentProfile) => void;
  onOpenAsTeacher?: (student: StudentProfile) => Promise<void> | void;
  onRefresh: () => Promise<void>;
}

export function StudentManagementPage({
  token,
  role,
  students,
  classes,
  onAddStudent,
  onEditStudent,
  onViewProfile,
  onOpenAsTeacher,
  onRefresh,
}: StudentManagementPageProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<StudentProfile | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const filtered = students.filter((s) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q || s.name.toLowerCase().includes(q) || s.studentId.toLowerCase().includes(q);
    const matchesClass = classFilter === 'all' || s.classId === classFilter;
    return matchesQ && matchesClass;
  });

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    try {
      await apiFetch(`/api/admin/students/${deleteTarget.id}`, { method: 'DELETE' }, token);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete student.');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onAddStudent}
          className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm cursor-pointer"
        >
          <UserPlus className="w-5 h-5" aria-hidden="true" />
          <span>Add Student</span>
        </button>
      </div>

      {error ? (
        <div role="alert" className="p-4 rounded-2xl bg-error-container text-on-error-container text-sm">
          {error}
        </div>
      ) : null}

      {/* Search & Class Filter */}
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
            placeholder="Search by student name or ID..."
            className="w-full min-h-[44px] pl-11 pr-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
          />
        </div>
        <select
          aria-label="Filter by class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant text-sm text-on-surface"
        >
          <option value="all">All Classes</option>
          {classes.map((cls) => (
            <option key={cls.id} value={cls.id}>
              {cls.name}
            </option>
          ))}
        </select>
      </div>

      {/* Student Table (PINs never shown in plain text) */}
      <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Student
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Student ID
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Assigned Class
              </th>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Access &amp; PIN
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
                  No students found yet.
                </td>
              </tr>
            ) : (
              filtered.map((student) => (
                <tr key={student.id} className="hover:bg-surface-container-low/50">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <AvatarImage avatar={student.avatar} alt={student.name} sizeClass="w-10 h-10" />
                      <div>
                        <p className="font-headline font-bold text-sm text-on-surface">
                          {student.name}
                        </p>
                        <p className="font-body text-xs text-on-surface-variant tabular-nums">
                          {student.stars} stars · {student.learningLevel === 'INTERMEDIATE' ? 'Intermediate' : student.learningLevel === 'ADVANCED' ? 'Advanced' : 'Beginner'} · {student.preferences.textSize}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 font-mono text-sm text-on-surface tabular-nums">
                    {student.studentId}
                  </td>
                  <td className="px-6 py-4 font-body text-sm text-on-surface-variant">
                    {classMap.get(student.classId) || 'Unassigned'}
                  </td>
                  <td className="px-6 py-4 font-body text-sm">
                    <div className="flex flex-col gap-1">
                      <span className="inline-flex items-center gap-1.5 text-on-surface-variant font-mono text-xs">
                        <Lock className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                        <span>{student.pinSet ? '•••• (Set)' : 'First-login setup'}</span>
                      </span>
                      <span className="inline-flex items-center self-start px-2 py-0.5 rounded-full bg-surface-container-low text-on-surface-variant text-[11px] font-semibold">
                        {student.accessMethod === 'TEACHER_ASSISTED' ? 'Teacher-Assisted' : 'Picture / PIN'}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {onOpenAsTeacher ? (
                        <button
                          type="button"
                          disabled={openingId === student.id}
                          onClick={async () => {
                            setOpeningId(student.id);
                            setError('');
                            try {
                              await onOpenAsTeacher(student);
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to open student session as teacher.',
                              );
                            } finally {
                              setOpeningId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-tertiary-container text-on-tertiary-container hover:opacity-90 font-headline font-bold text-xs cursor-pointer disabled:opacity-60"
                        >
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{openingId === student.id ? 'Opening...' : 'Open as Teacher'}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onViewProfile(student)}
                        className="px-3.5 py-1.5 rounded-full bg-surface-container-low text-on-surface hover:bg-surface-container-high font-headline font-bold text-xs cursor-pointer"
                      >
                        Profile
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditStudent(student)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary-container hover:opacity-90 font-headline font-bold text-xs cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      {role === 'Administrator' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(student)}
                          aria-label={`Delete ${student.name}`}
                          className="w-8 h-8 rounded-full text-error hover:bg-error-container inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface">
            <h2 className="font-headline font-bold text-xl mb-2">Remove student profile?</h2>
            <p className="font-body text-base text-on-surface-variant mb-6">
              Are you sure you want to remove {deleteTarget.name} ({deleteTarget.studentId})?
            </p>
            <footer className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] px-5 rounded-full bg-surface-container-low font-headline font-bold text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="min-h-[44px] px-6 rounded-full bg-error text-on-error font-headline font-bold text-sm cursor-pointer"
              >
                Remove Student
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
