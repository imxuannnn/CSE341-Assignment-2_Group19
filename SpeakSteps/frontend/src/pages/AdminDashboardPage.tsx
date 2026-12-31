import { useState } from 'react';
import {
  Activity,
  BarChart3,
  Baby,
  Building2,
  CheckCircle2,
  ClipboardClock,
  GraduationCap,
  Smile,
  Star,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { StaffRoute } from '../components/StaffLayout.tsx';
import { apiFetch } from '../lib/api.ts';
import type { ActivityLogEntry, Classroom, StaffUser, StudentProfile } from '../types.ts';

interface AdminDashboardPageProps {
  token: string;
  staffUsers: StaffUser[];
  students: StudentProfile[];
  classes: Classroom[];
  activityLogs: ActivityLogEntry[];
  onNavigate: (route: StaffRoute) => void;
  onOpenNewStudent: () => void;
  onRefresh: () => Promise<void>;
}

export function AdminDashboardPage({
  token,
  staffUsers,
  students,
  classes,
  activityLogs,
  onNavigate,
  onOpenNewStudent,
  onRefresh,
}: AdminDashboardPageProps) {
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [confirmResolve, setConfirmResolve] = useState<ActivityLogEntry | null>(null);
  const [resolveError, setResolveError] = useState('');
  const teachers = staffUsers.filter((u) => u.role === 'Teacher');
  const activeTeachers = teachers.filter((t) => t.status === 'Active');
  const pendingTeachers = teachers.filter((t) => t.status === 'Pending');
  const resetRequests = activityLogs.filter((log) => {
    const lower = log.action.toLowerCase();
    return lower.includes('password reset requested') || lower.includes('pin reset requested');
  });

  const handleConfirmResolve = async () => {
    if (!confirmResolve) return;
    const logId = confirmResolve.id;
    setResolvingId(logId);
    setResolveError('');
    try {
      await apiFetch(
        `/api/admin/password-reset-requests/${encodeURIComponent(logId)}`,
        { method: 'DELETE' },
        token,
      );
      setConfirmResolve(null);
      await onRefresh();
    } catch (err) {
      setResolveError(
        err instanceof Error ? err.message : 'Unable to resolve reset request.',
      );
      setConfirmResolve(null);
    } finally {
      setResolvingId(null);
    }
  };

  const classDistribution = classes.map((cls) => ({
    id: cls.id,
    name: cls.name,
    code: cls.classCode,
    count: students.filter((s) => s.classId === cls.id).length,
  }));
  const maxClassCount = Math.max(1, ...classDistribution.map((c) => c.count));

  return (
    <div className="flex flex-col gap-8">
      {resolveError ? (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-error-container text-on-error-container text-sm"
        >
          {resolveError}
        </div>
      ) : null}
      {/* Password / PIN Reset Request Notice */}
      {resetRequests.length > 0 ? (
        <section
          role="alert"
          aria-label="Password and PIN reset requests"
          className="bg-warning-container border-2 border-warning rounded-3xl p-6 shadow-sm flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-headline font-bold text-xl text-on-warning-container">
                Reset Request{resetRequests.length === 1 ? '' : 's'} ({resetRequests.length})
              </h2>
              <p className="font-body text-sm text-on-warning-container mt-1">
                Reset teacher passwords in <strong>User Management</strong> or student PINs in <strong>Student Management</strong>, then manually send the new login details to their personal email.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('admin-users')}
                className="min-h-[40px] px-4 rounded-full bg-surface-container-lowest text-warning font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
              >
                User Management
              </button>
              <button
                type="button"
                onClick={() => onNavigate('staff-students')}
                className="min-h-[40px] px-4 rounded-full bg-surface-container-lowest text-warning font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
              >
                Student Management
              </button>
            </div>
          </div>
          <ul className="flex flex-col gap-2">
            {resetRequests.slice(0, 5).map((req) => (
              <li
                key={req.id}
                className="rounded-2xl bg-surface-container-lowest/80 border border-outline-variant px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="font-body text-sm text-on-surface min-w-0 flex-1">
                  <strong className="font-headline">{req.account}</strong> — {req.action}
                  <span className="block text-xs text-on-surface-variant tabular-nums mt-0.5">
                    {req.timestamp}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={resolvingId === req.id}
                  onClick={() => setConfirmResolve(req)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-surface-container-lowest border border-outline-variant text-on-surface font-headline font-bold text-xs hover:bg-success-container hover:text-on-success-container disabled:opacity-60 cursor-pointer shrink-0 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{resolvingId === req.id ? 'Resolving...' : 'Mark as Resolved'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Summary Cards */}
      <section
        aria-label="Summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch"
      >
        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                Total Teachers
              </h2>
              <p className="font-body text-sm text-on-surface-variant">Active staff educators</p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-on-primary-container shrink-0">
              <GraduationCap className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {activeTeachers.length}
          </p>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                Total Students
              </h2>
              <p className="font-body text-sm text-on-surface-variant">Enrolled learners</p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-tertiary-container text-on-tertiary-container shrink-0">
              <Smile className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {students.length}
          </p>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                Total Classes
              </h2>
              <p className="font-body text-sm text-on-surface-variant">PPDK USM classrooms</p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-secondary-container text-on-secondary-container shrink-0">
              <Users className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {classes.length}
          </p>
        </article>

        <article className="bg-warning-container border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-warning-container">
                Pending Registrations
              </h2>
              <p className="font-body text-sm text-on-warning-container">Awaiting approval</p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-surface-container-lowest text-warning shrink-0">
              <ClipboardClock className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <div className="flex items-center justify-between gap-2">
            <p className="font-headline font-bold text-3xl text-on-warning-container tabular-nums">
              {pendingTeachers.length}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('admin-teachers')}
              className="px-4 py-1.5 rounded-full bg-surface-container-lowest text-warning font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
            >
              Review
            </button>
          </div>
        </article>
      </section>

      {/* Quick Actions */}
      <section className="flex flex-col gap-4">
        <h2 className="font-headline font-bold text-xl text-on-surface">Quick Actions</h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('admin-users')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-5 h-5" aria-hidden="true" />
            <span>Manage Users</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin-teachers')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-secondary-container text-on-secondary-container hover:opacity-90 font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserCheck className="w-5 h-5" aria-hidden="true" />
            <span>Approve Teachers</span>
          </button>
          <button
            type="button"
            onClick={onOpenNewStudent}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-tertiary-container text-on-tertiary-container hover:opacity-90 font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Baby className="w-5 h-5" aria-hidden="true" />
            <span>Add Student Profile</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('staff-classes')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary-container text-on-primary-container hover:opacity-90 font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Building2 className="w-5 h-5" aria-hidden="true" />
            <span>Create Class</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('teacher-progress')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-surface-container-low border border-outline-variant text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Activity className="w-5 h-5" aria-hidden="true" />
            <span>Student Progress</span>
          </button>
        </div>
      </section>

      {/* Two-Column Section: Recent Activity & Class Enrollment Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Recent Account Activity */}
        <section className="lg:col-span-7 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Recent Account Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('admin-activity')}
              className="font-headline font-bold text-sm text-primary hover:underline cursor-pointer"
            >
              View All ({activityLogs.length})
            </button>
          </div>
          <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant">
                    Account
                  </th>
                  <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant">
                    Action
                  </th>
                  <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant text-right">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {activityLogs.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center font-body text-base text-on-surface-variant">
                      No recent account activity yet.
                    </td>
                  </tr>
                ) : (
                  activityLogs.slice(0, 6).map((log) => (
                    <tr key={log.id} className="hover:bg-surface-container-low/60">
                      <td className="px-5 py-3.5 font-headline font-semibold text-sm text-on-surface">
                        {log.account}
                      </td>
                      <td className="px-5 py-3.5 font-body text-sm text-on-surface-variant">
                        {log.action}
                      </td>
                      <td className="px-5 py-3.5 font-body text-xs text-on-surface-variant text-right whitespace-nowrap tabular-nums">
                        {log.timestamp}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Students per Class Chart */}
        <section className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-5">
          <h2 className="font-headline font-bold text-xl text-on-surface">
            Students by Class
          </h2>
          {classDistribution.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center justify-center gap-2">
              <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
                <BarChart3 className="w-6 h-6" aria-hidden="true" />
              </span>
              <p className="font-body text-base text-on-surface-variant">
                No classes or students enrolled yet.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {classDistribution.map((item) => {
                const widthPct = Math.max(8, Math.round((item.count / maxClassCount) * 100));
                return (
                  <div key={item.id} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-headline font-semibold text-on-surface">
                        {item.name}{' '}
                        <span className="font-mono text-xs text-on-surface-variant">
                          · {item.code}
                        </span>
                      </span>
                      <span className="font-headline font-bold text-primary tabular-nums">
                        {item.count} {item.count === 1 ? 'student' : 'students'}
                      </span>
                    </div>
                    <div className="w-full h-3 rounded-full bg-surface-container-high overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Student Progress Snapshot */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Student Progress
            </h2>
            <p className="font-body text-sm text-on-surface-variant">
              Live snapshot across all classes — synced with Teacher and Student dashboards
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('teacher-progress')}
            className="font-headline font-bold text-sm text-primary hover:underline cursor-pointer"
          >
            Open Full Progress
          </button>
        </div>
        <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant">
                  Student
                </th>
                <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant">
                  Student ID
                </th>
                <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant">
                  Class
                </th>
                <th scope="col" className="px-5 py-3.5 font-body font-semibold text-sm text-on-surface-variant text-right">
                  Stars
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {students.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center font-body text-base text-on-surface-variant">
                    No students enrolled yet.
                  </td>
                </tr>
              ) : (
                students.map((stu) => {
                  const clsName = classes.find((c) => c.id === stu.classId)?.name || 'Unassigned';
                  return (
                    <tr key={stu.id} className="hover:bg-surface-container-low/60">
                      <td className="px-5 py-3.5 font-headline font-semibold text-sm text-on-surface">
                        {stu.name}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-on-surface-variant">
                        {stu.studentId}
                      </td>
                      <td className="px-5 py-3.5 font-body text-sm text-on-surface-variant">
                        {clsName}
                      </td>
                      <td className="px-5 py-3.5 text-right tabular-nums">
                        <span className="inline-flex items-center gap-1 font-headline font-bold text-sm text-primary">
                          <Star className="w-4 h-4 fill-primary" aria-hidden="true" />
                          {stu.stars}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {confirmResolve ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolve-reset-title"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-md w-full text-on-surface flex flex-col gap-4">
            <h2 id="resolve-reset-title" className="font-headline font-bold text-xl text-on-surface">
              Confirm Reset Request Resolved
            </h2>
            <p className="font-body text-sm text-on-surface-variant">
              Have you already reset the password/PIN for{' '}
              <strong className="font-headline text-on-surface">{confirmResolve.account}</strong>{' '}
              and sent the new login details to their personal email?
            </p>
            <footer className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resolvingId === confirmResolve.id}
                onClick={() => setConfirmResolve(null)}
                className="min-h-[44px] px-5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
              >
                No, Keep Notice
              </button>
              <button
                type="button"
                disabled={resolvingId === confirmResolve.id}
                onClick={() => void handleConfirmResolve()}
                className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
              >
                {resolvingId === confirmResolve.id ? 'Resolving...' : 'Yes, I Have Resolved'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
