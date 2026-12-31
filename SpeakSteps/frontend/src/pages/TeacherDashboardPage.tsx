import { AudioLines, KeyRound, Smile, TrendingUp, UserPlus, Users } from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import type { StaffRoute } from '../components/StaffLayout.tsx';
import type { ActivityLogEntry, Classroom, LearningActivity, StudentProfile } from '../types.ts';

interface TeacherDashboardPageProps {
  students: StudentProfile[];
  classes: Classroom[];
  activities: LearningActivity[];
  activityLogs?: ActivityLogEntry[];
  onNavigate: (route: StaffRoute) => void;
  onAddStudent: () => void;
  onViewStudent: (student: StudentProfile) => void;
  onEditStudent?: (student: StudentProfile) => void;
}

export function TeacherDashboardPage({
  students,
  classes,
  activities,
  activityLogs = [],
  onNavigate,
  onAddStudent,
  onViewStudent,
  onEditStudent,
}: TeacherDashboardPageProps) {
  const classMap = new Map(classes.map((c) => [c.id, c.name]));
  const pinResetRequests = activityLogs.filter((log) =>
    log.action.toLowerCase().includes('pin reset requested'),
  );

  return (
    <div className="flex flex-col gap-8">
      {/* Student PIN Reset Requests */}
      {pinResetRequests.length > 0 ? (
        <section
          role="alert"
          aria-label="Student PIN reset requests"
          className="bg-warning-container border-2 border-warning rounded-3xl p-6 shadow-sm flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-headline font-bold text-xl text-on-warning-container">
                Student PIN Reset Request{pinResetRequests.length === 1 ? '' : 's'} ({pinResetRequests.length})
              </h2>
              <p className="font-body text-sm text-on-warning-container mt-1">
                Reset the student&apos;s 4-digit PIN in <strong>My Students</strong> and send the new PIN to their personal email. Once you save the new PIN, this notice clears automatically for both you and the Admin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('staff-students')}
              className="min-h-[40px] px-4 rounded-full bg-surface-container-lowest text-warning font-headline font-bold text-xs hover:opacity-90 cursor-pointer shrink-0"
            >
              Go to My Students
            </button>
          </div>
          <ul className="flex flex-col gap-2">
            {pinResetRequests.map((req) => {
              const matchedStu = students.find((s) => req.action.includes(`(${s.studentId}`));
              return (
                <li
                  key={req.id}
                  className="rounded-2xl bg-surface-container-lowest/85 border border-outline-variant px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="font-body text-sm text-on-surface min-w-0 flex-1">
                    <strong className="font-headline">{req.account}</strong> — {req.action}
                    <span className="block text-xs text-on-surface-variant tabular-nums mt-0.5">
                      {req.timestamp}
                    </span>
                  </div>
                  {matchedStu && onEditStudent ? (
                    <button
                      type="button"
                      onClick={() => onEditStudent(matchedStu)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-primary text-on-primary font-headline font-bold text-xs hover:opacity-90 cursor-pointer shrink-0"
                    >
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      <span>Change PIN</span>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {/* Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                My Students
              </h2>
              <p className="font-body text-sm text-on-surface-variant">
                In your assigned classes
              </p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-tertiary-container text-on-tertiary-container">
              <Smile className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {students.length}
          </p>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                My Classes
              </h2>
              <p className="font-body text-sm text-on-surface-variant">
                {classes.length > 0
                  ? classes.map((c) => c.name).join(', ')
                  : 'No classes assigned'}
              </p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-on-primary-container">
              <Users className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {classes.length}
          </p>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4 h-full">
          <header className="flex items-start justify-between">
            <div>
              <h2 className="font-headline font-semibold text-lg text-on-surface-variant">
                Assigned Activities
              </h2>
              <p className="font-body text-sm text-on-surface-variant">
                Active speech modules
              </p>
            </div>
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-secondary-container text-on-secondary-container">
              <AudioLines className="w-6 h-6" aria-hidden="true" />
            </span>
          </header>
          <p className="font-headline font-bold text-3xl text-on-surface tabular-nums">
            {activities.length}
          </p>
        </article>
      </section>

      {/* Quick Actions */}
      <section className="flex flex-col gap-4">
        <h2 className="font-headline font-bold text-xl text-on-surface">Quick Actions</h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onAddStudent}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm font-headline font-bold text-sm cursor-pointer"
          >
            <UserPlus className="w-5 h-5" aria-hidden="true" />
            <span>Add Student</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('staff-students')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-sm cursor-pointer"
          >
            <Smile className="w-5 h-5" aria-hidden="true" />
            <span>View Students</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('staff-classes')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-tertiary-container text-on-tertiary-container font-headline font-bold text-sm cursor-pointer"
          >
            <Users className="w-5 h-5" aria-hidden="true" />
            <span>Manage Classes</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('teacher-progress')}
            className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-sm cursor-pointer"
          >
            <TrendingUp className="w-5 h-5" aria-hidden="true" />
            <span>View Progress</span>
          </button>
        </div>
      </section>

      {/* Recently Accessed Student Profiles */}
      <section className="flex flex-col gap-4">
        <h2 className="font-headline font-bold text-xl text-on-surface">
          Recently Accessed Student Profiles
        </h2>
        {students.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center flex flex-col items-center gap-2 shadow-sm">
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
              <Smile className="w-6 h-6" aria-hidden="true" />
            </span>
            <p className="font-body text-base text-on-surface-variant">
              No recently accessed student profiles yet.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {students.slice(0, 4).map((stu) => (
              <button
                key={stu.id}
                type="button"
                onClick={() => onViewStudent(stu)}
                className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-5 shadow-sm hover:border-primary text-left flex flex-col gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <AvatarImage avatar={stu.avatar} alt={stu.name} sizeClass="w-12 h-12" />
                  <div className="min-w-0">
                    <p className="font-headline font-bold text-base text-on-surface truncate">
                      {stu.name}
                    </p>
                    <p className="font-mono text-xs text-on-surface-variant">{stu.studentId}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-on-surface-variant pt-2 border-t border-outline-variant">
                  <span className="truncate">{classMap.get(stu.classId) || 'Unassigned'}</span>
                  <span className="font-headline font-bold text-primary tabular-nums shrink-0">
                    {stu.stars} stars
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
