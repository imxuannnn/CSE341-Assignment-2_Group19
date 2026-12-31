import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Play, Save, TrendingUp } from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import type { Classroom, LearningLevel, StudentProfile } from '../types.ts';

interface StudentProfilePageProps {
  token: string;
  student: StudentProfile;
  classes: Classroom[];
  onBack: () => void;
  onResetPin: () => void;
  onViewProgress?: () => void;
  onOpenAsTeacher?: (student: StudentProfile) => Promise<void> | void;
  onSaved: (updated: StudentProfile) => Promise<void>;
}

export function StudentProfilePage({
  token,
  student,
  classes,
  onBack,
  onResetPin,
  onViewProgress,
  onOpenAsTeacher,
  onSaved,
}: StudentProfilePageProps) {
  const [name, setName] = useState(student.name);
  const [studentId, setStudentId] = useState(student.studentId);
  const [classId, setClassId] = useState(student.classId);
  const [guardianContact, setGuardianContact] = useState(student.guardianContact || '');
  const [teacherNotes, setTeacherNotes] = useState(student.teacherNotes || '');
  const [learningLevel, setLearningLevel] = useState<LearningLevel>(
    student.learningLevel || 'BEGINNER',
  );
  const [individualGoals, setIndividualGoals] = useState(student.individualGoals || '');
  const [dailyGoalWords, setDailyGoalWords] = useState(
    student.dailyGoalWords ? String(student.dailyGoalWords) : '',
  );
  const [openingAssisted, setOpeningAssisted] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setToast('');
    setSaving(true);
    try {
      const res = await apiFetch<{ student: StudentProfile }>(
        `/api/staff/students/${student.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            studentId: studentId.trim(),
            classId,
            guardianContact: guardianContact.trim(),
            teacherNotes: teacherNotes.trim(),
            learningLevel,
            individualGoals: individualGoals.trim(),
            dailyGoalWords: dailyGoalWords.trim() ? Number.parseInt(dailyGoalWords.trim(), 10) : 0,
          }),
        },
        token,
      );
      setToast(`Profile updated for ${res.student.name}.`);
      await onSaved(res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <h1 className="font-headline font-bold text-2xl text-on-surface">Student Profile</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenAsTeacher ? (
            <button
              type="button"
              disabled={openingAssisted}
              onClick={async () => {
                setOpeningAssisted(true);
                setError('');
                try {
                  await onOpenAsTeacher(student);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to start assisted session.');
                } finally {
                  setOpeningAssisted(false);
                }
              }}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-tertiary-container text-on-tertiary-container font-headline font-bold text-sm hover:opacity-90 cursor-pointer disabled:opacity-60"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>{openingAssisted ? 'Opening...' : 'Open as Teacher'}</span>
            </button>
          ) : null}
          {onViewProgress ? (
            <button
              type="button"
              onClick={onViewProgress}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-sm hover:opacity-90 cursor-pointer"
            >
              <TrendingUp className="w-4 h-4" aria-hidden="true" />
              <span>View Progress Dashboard</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onResetPin}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-sm hover:opacity-90 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Reset PIN &amp; Preferences</span>
          </button>
        </div>
      </header>

      <main className="flex-1 py-8 px-4 max-w-4xl w-full mx-auto flex flex-col gap-6">
        {toast ? (
          <div
            role="status"
            className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="font-body text-base">{toast}</span>
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="p-4 rounded-2xl bg-error-container text-on-error-container text-sm">
            {error}
          </div>
        ) : null}

        {/* Identity Card */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col sm:flex-row items-center gap-6">
          <AvatarImage
            avatar={student.avatar}
            alt={name || student.name}
            sizeClass="w-24 h-24"
            borderClass="border-4 border-primary-container"
          />
          <div className="flex-1 text-center sm:text-left flex flex-col gap-1.5">
            <h2 className="font-headline font-bold text-2xl text-on-surface">
              {name || student.name}
            </h2>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-sm text-on-surface-variant">
              <span className="font-mono font-semibold text-on-surface">{studentId}</span>
              <span aria-hidden="true">·</span>
              <span>{classMap.get(classId) || 'No class assigned'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-secondary tabular-nums">
                {student.stars} Stars Earned
              </span>
              <span aria-hidden="true">·</span>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface">
                {student.accessMethod === 'TEACHER_ASSISTED' ? 'Last access: Teacher-Assisted' : 'Last access: Picture / PIN'}
              </span>
            </div>
          </div>
        </section>

        {/* Profile Details Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-6"
        >
          <div>
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Profile Information
            </h2>
            <p className="font-body text-sm text-on-surface-variant">
              Update the student&apos;s name, ID, assigned class, or guardian contact details.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Student Full Name
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">Student ID</span>
              <input
                type="text"
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant font-mono focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Assigned Class
              </span>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              >
                <option value="">Select a class</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({cls.classCode})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Parent / Guardian Contact
              </span>
              <input
                type="tel"
                value={guardianContact}
                onChange={(e) => setGuardianContact(e.target.value)}
                placeholder="+60 ..."
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Learning Level
              </span>
              <select
                value={learningLevel}
                onChange={(e) => setLearningLevel(e.target.value as LearningLevel)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              >
                <option value="BEGINNER">Beginner</option>
                <option value="INTERMEDIATE">Intermediate</option>
                <option value="ADVANCED">Advanced</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Daily Word Goal
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={dailyGoalWords}
                onChange={(e) => setDailyGoalWords(e.target.value)}
                placeholder="e.g. 5"
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm text-on-surface">
              Individual Learning Goals
            </span>
            <textarea
              rows={3}
              value={individualGoals}
              onChange={(e) => setIndividualGoals(e.target.value)}
              placeholder="List this student's individual pronunciation learning goals (one per line)..."
              className="p-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm text-on-surface">Teacher Notes</span>
            <textarea
              rows={3}
              value={teacherNotes}
              onChange={(e) => setTeacherNotes(e.target.value)}
              placeholder="Add teacher notes..."
              className="p-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
            />
          </label>

          <footer className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 min-h-[48px] px-8 rounded-full bg-primary text-on-primary shadow-sm font-headline font-bold text-sm hover:opacity-95 cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </footer>
        </form>
      </main>
    </div>
  );
}
