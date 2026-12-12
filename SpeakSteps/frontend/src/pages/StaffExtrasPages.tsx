import { useState, type FormEvent } from 'react';
import { BookOpenCheck, CheckCircle2, Star } from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import type {
  PracticeAttempt,
  StaffUser,
  StudentProfile,
} from '../types.ts';

export function LearningActivitiesPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-3 shadow-sm">
        <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
          <BookOpenCheck className="w-7 h-7" aria-hidden="true" />
        </span>
        <p className="font-headline font-semibold text-lg text-on-surface">
          No learning activities yet
        </p>
      </div>
    </div>
  );
}

interface StudentProgressPageProps {
  students: StudentProfile[];
  attempts: PracticeAttempt[];
  onViewStudent: (student: StudentProfile) => void;
}

export function StudentProgressPage({
  students,
  attempts,
  onViewStudent,
}: StudentProgressPageProps) {
  const studentMap = new Map(students.map((s) => [s.id, s]));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {students.map((stu) => {
          const goalPct = Math.min(
            100,
            Math.round((stu.wordsCompletedToday / Math.max(1, stu.dailyGoalWords)) * 100),
          );
          return (
            <article
              key={stu.id}
              className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <AvatarImage avatar={stu.avatar} alt={stu.name} sizeClass="w-12 h-12" />
                  <div>
                    <h2 className="font-headline font-bold text-lg text-on-surface">{stu.name}</h2>
                    <p className="font-mono text-xs text-on-surface-variant">{stu.studentId}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-warning font-headline font-bold text-base tabular-nums">
                  <Star className="w-5 h-5 fill-current" aria-hidden="true" />
                  <span>{stu.stars} Stars</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold text-on-surface-variant">
                  <span>Daily Pronunciation Goal</span>
                  <span className="tabular-nums">
                    {stu.wordsCompletedToday} / {stu.dailyGoalWords} Words
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-surface-container-high overflow-hidden">
                  <div className="h-full bg-primary rounded-full" style={{ width: `${goalPct}%` }} />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-outline-variant text-xs text-on-surface-variant">
                <span>
                  Badges: {stu.badges.length > 0 ? stu.badges.join(', ') : 'None earned yet'}
                </span>
                <button
                  type="button"
                  onClick={() => onViewStudent(stu)}
                  className="font-headline font-bold text-primary hover:underline cursor-pointer"
                >
                  Open Profile
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-headline font-bold text-xl text-on-surface">
          Recent Pronunciation Practice Attempts
        </h2>
        <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-6 py-4 text-sm font-semibold text-on-surface-variant">
                  Student
                </th>
                <th scope="col" className="px-6 py-4 text-sm font-semibold text-on-surface-variant">
                  Word
                </th>
                <th scope="col" className="px-6 py-4 text-sm font-semibold text-on-surface-variant">
                  Spoken Attempt
                </th>
                <th scope="col" className="px-6 py-4 text-sm font-semibold text-on-surface-variant">
                  Feedback
                </th>
                <th scope="col" className="px-6 py-4 text-sm font-semibold text-on-surface-variant text-right">
                  Stars
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {attempts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-sm text-on-surface-variant">
                    Practice attempts will appear here as students practise words.
                  </td>
                </tr>
              ) : (
                attempts.map((att) => (
                  <tr key={att.id}>
                    <td className="px-6 py-4 font-headline font-bold text-sm text-on-surface">
                      {studentMap.get(att.studentId)?.name || att.studentId}
                    </td>
                    <td className="px-6 py-4 font-semibold text-sm text-primary">{att.word}</td>
                    <td className="px-6 py-4 text-sm text-on-surface-variant">
                      &ldquo;{att.spokenText}&rdquo;
                    </td>
                    <td className="px-6 py-4 text-sm text-on-surface-variant">
                      {att.feedbackMessage}
                    </td>
                    <td className="px-6 py-4 text-right font-headline font-bold text-sm text-warning tabular-nums">
                      +{att.starsEarned}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface StaffSettingsPageProps {
  token: string;
  currentUser: StaffUser;
  institutionName: string;
  teacherInviteCode: string;
  onRefresh: () => Promise<void>;
}

export function StaffSettingsPage({
  token,
  currentUser,
  institutionName,
  teacherInviteCode,
  onRefresh,
}: StaffSettingsPageProps) {
  const [displayName, setDisplayName] = useState(currentUser.name);
  const [instName, setInstName] = useState(institutionName);
  const [inviteCode, setInviteCode] = useState(teacherInviteCode);
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(
        '/api/staff/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: displayName.trim(),
            institutionName: instName.trim(),
            teacherInviteCode: inviteCode.trim(),
          }),
        },
        token,
      );
      setToast('Settings updated successfully.');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl flex flex-col gap-6">
      {toast ? (
        <div
          role="status"
          className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center gap-2"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-sm">{toast}</span>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-5"
      >
        <h2 className="font-headline font-bold text-xl text-on-surface">
          Account &amp; Portal Settings
        </h2>

        <label className="flex flex-col gap-1.5">
          <span className="font-body font-semibold text-sm">Display Name</span>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
          />
        </label>

        {currentUser.role === 'Administrator' ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">Centre / Institution Name</span>
              <input
                type="text"
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">
                Teacher Sign-Up Invitation Code
              </span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant font-mono"
              />
              <span className="text-xs text-on-surface-variant">
                Share this code with new teachers at PPDK USM so they can submit registration requests.
              </span>
            </label>
          </>
        ) : null}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-8 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
