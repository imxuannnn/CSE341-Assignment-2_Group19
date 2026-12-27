import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CloudOff,
  Flame,
  Gamepad2,
  ClipboardList,
  Accessibility as AccessibilityIcon,
  LogOut,
  Mic,
  RefreshCw,
  Star,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { AccessibilityPanel } from '../accessibility/AccessibilityPanel.tsx';
import { StudentAccessibilityBridge } from '../accessibility/StudentAccessibilityBridge.tsx';
import { StudentLessonPlanView } from '../lesson/StudentLessonPlanView.tsx';
import { StudentRewardsView } from '../rewards/StudentRewardsView.tsx';
import { StudentLessonBrowser } from '../components/pronunciation/StudentLessonBrowser.tsx';
import { StudentLessonPlayer } from '../components/pronunciation/StudentLessonPlayer.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  fetchMyStudentRewards,
  type StudentRewardsOverviewDto,
} from '../lib/rewardsApi.ts';
import {
  countPendingAttempts,
  getDashboardCache,
  saveDashboardCache,
} from '../lib/offlineDb.ts';
import { syncPendingAttempts } from '../lib/offlineSync.ts';
import { loadStudentLessons } from '../lib/pronunciationOffline.ts';
import type {
  LearningActivity,
  PracticeAttempt,
  StudentLessonActivity,
  StudentProfile,
} from '../types.ts';

interface StudentDashboardPageProps {
  token: string;
  initialStudent: StudentProfile;
  onLogout: () => void;
}

type StudentTab = 'home' | 'activities' | 'practise' | 'progress' | 'rewards' | 'plan' | 'settings';

const TAB_EMPTY_STATES: Record<
  Exclude<StudentTab, 'home'>,
  { title: string; emptyLabel: string }
> = {
  activities: {
    title: 'My Activities',
    emptyLabel: 'No activities yet',
  },
  practise: {
    title: 'Practise Pronunciation',
    emptyLabel: 'No pronunciation exercises yet',
  },
  progress: {
    title: 'My Progress',
    emptyLabel: 'No progress yet',
  },
  rewards: {
    title: 'My Rewards',
    emptyLabel: 'No rewards yet',
  },
  plan: {
    title: 'My Lesson Plan',
    emptyLabel: 'No lesson plan yet',
  },
  settings: {
    title: 'My Settings',
    emptyLabel: '',
  },
};

export function StudentDashboardPage({
  token,
  initialStudent,
  onLogout,
}: StudentDashboardPageProps) {
  const [student, setStudent] = useState<StudentProfile>(initialStudent);
  const [className, setClassName] = useState('No class assigned');
  const [, setActivities] = useState<LearningActivity[]>([]);
  const [, setAttempts] = useState<PracticeAttempt[]>([]);
  const [activeTab, setActiveTab] = useState<StudentTab>('home');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  // Pronunciation lessons (cached in IndexedDB for offline use).
  const [lessons, setLessons] = useState<StudentLessonActivity[]>([]);
  const [lessonsLoading, setLessonsLoading] = useState(true);
  const [openLesson, setOpenLesson] = useState<StudentLessonActivity | null>(null);

  const loadLessons = useCallback(async () => {
    setLessonsLoading(true);
    try {
      const result = await loadStudentLessons(initialStudent.id, token);
      setLessons(result.activities);
      if (result.source === 'cache') setIsOffline(true);
    } catch {
      // Keep whatever is already on screen.
    } finally {
      setLessonsLoading(false);
    }
  }, [initialStudent.id, token]);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiFetch<{
        student: StudentProfile;
        className: string;
        activities?: LearningActivity[];
        attempts?: PracticeAttempt[];
      }>('/api/student/dashboard', {}, token);

      const nextActivities = res.activities ?? [];
      const nextAttempts = res.attempts ?? [];

      setStudent(res.student);
      setClassName(res.className);
      setActivities(nextActivities);
      setAttempts(nextAttempts);
      setIsOffline(false);

      fetchMyStudentRewards(token)
        .then((rw) => setRewardsOverview(rw))
        .catch(() => {});

      await saveDashboardCache({
        studentId: res.student.id,
        student: res.student,
        className: res.className,
        activities: nextActivities,
        attempts: nextAttempts,
        updatedAt: new Date().toISOString(),
      }).catch(() => {
        // Ignore IndexedDB storage errors
      });
    } catch {
      const cached = await getDashboardCache(initialStudent.id).catch(() => null);
      if (cached) {
        setStudent(cached.student);
        setClassName(cached.className);
        setActivities(cached.activities);
        setAttempts(cached.attempts);
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOffline(true);
      }
    }

    const remaining = await countPendingAttempts(initialStudent.id).catch(() => 0);
    setPendingCount(remaining);
  }, [initialStudent.id, token]);

  useEffect(() => {
    let active = true;

    const runSyncAndLoad = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        const { syncedCount, remainingCount } = await syncPendingAttempts(
          initialStudent.id,
          token,
        ).catch(() => ({ syncedCount: 0, remainingCount: 0 }));

        if (!active) return;
        setPendingCount(remainingCount);
        if (syncedCount > 0) {
          setSyncNotice(
            `Synced ${syncedCount} offline practice attempt${syncedCount === 1 ? '' : 's'}.`,
          );
        }
      }
      if (active) {
        await Promise.all([loadDashboard(), loadLessons()]);
      }
    };

    void runSyncAndLoad();

    const handleOnline = () => {
      setIsOffline(false);
      void runSyncAndLoad();
    };
    const handleOffline = () => {
      setIsOffline(true);
      void countPendingAttempts(initialStudent.id)
        .then((count) => {
          if (active) setPendingCount(count);
        })
        .catch(() => {});
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [initialStudent.id, loadDashboard, loadLessons, token]);

  // Text size / contrast / motion are applied app-wide, live, by the M3 AccessibilityProvider
  // (see StudentAccessibilityBridge below), so no per-page classes are needed here.
  const rootA11yClass = '';

  const goalPct =
    student.dailyGoalWords > 0
      ? Math.min(100, Math.round((student.wordsCompletedToday / student.dailyGoalWords) * 100))
      : 0;

  return (
    <div className={`min-h-screen flex flex-col bg-surface text-on-surface ${rootA11yClass}`}>
      <StudentAccessibilityBridge token={token} student={initialStudent} />
      {/* Simple Child-Friendly Top Bar */}
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <AvatarImage
            avatar={student.avatar}
            alt={student.name}
            sizeClass="w-14 h-14"
            borderClass="border-4 border-primary-container"
          />
          <div className="min-w-0">
            <h1 className="font-headline font-bold text-xl md:text-2xl text-on-surface truncate">
              Welcome, {student.name}! Ready to speak?
            </h1>
            <p className="font-body text-sm md:text-base text-on-surface-variant truncate">
              {className}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-sm hover:opacity-90 shrink-0 cursor-pointer"
        >
          <LogOut className="w-5 h-5" aria-hidden="true" />
          <span>Log Out</span>
        </button>
      </header>

      <main className="flex-1 py-8 px-4 md:px-8 max-w-5xl w-full mx-auto flex flex-col gap-8">
        {(isOffline || pendingCount > 0 || syncNotice) && (
          <div
            role="status"
            className="rounded-2xl border-2 border-outline-variant bg-surface-container-low px-5 py-3 flex items-center gap-3 text-sm font-headline font-semibold text-on-surface"
          >
            {isOffline ? (
              <>
                <CloudOff className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
                <span>
                  Offline mode — showing saved lessons.
                  {pendingCount > 0
                    ? ` ${pendingCount} practice attempt${pendingCount === 1 ? '' : 's'} waiting to sync.`
                    : ''}
                </span>
              </>
            ) : pendingCount > 0 ? (
              <>
                <RefreshCw className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
                <span>
                  {pendingCount} offline practice attempt{pendingCount === 1 ? '' : 's'} waiting to sync.
                </span>
              </>
            ) : (
              <>
                <RefreshCw className="w-5 h-5 text-success shrink-0" aria-hidden="true" />
                <span>{syncNotice}</span>
              </>
            )}
          </div>
        )}

        {/* Stars, Badges, Weekly Streak & Daily Progress */}
        <section className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-6 items-center">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-warning-container text-warning shrink-0">
              <Star className="w-7 h-7 fill-current" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline font-bold text-2xl text-on-surface tabular-nums">
                {student.stars} Stars
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                Keep practising to earn stars
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-secondary-container text-secondary shrink-0">
              <Award className="w-7 h-7" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline font-bold text-2xl text-on-surface tabular-nums">
                {student.badges.length} {student.badges.length === 1 ? 'Badge' : 'Badges'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpenLesson(null);
                  setActiveTab('rewards');
                }}
                className="inline-flex items-center gap-1 font-headline font-bold text-sm text-secondary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary cursor-pointer"
              >
                <span>View Badges</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary-container text-primary shrink-0">
              <Flame className="w-7 h-7" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline font-bold text-xl text-on-surface tabular-nums">
                {rewardsOverview?.streak.currentStreakWeeks ?? 0}{' '}
                {(rewardsOverview?.streak.currentStreakWeeks ?? 0) === 1 ? 'Week' : 'Weeks'}
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                Weekly practice streak
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex justify-between font-headline font-bold text-sm text-on-surface">
              <span>Today&apos;s Goal</span>
              <span className="tabular-nums">
                {student.wordsCompletedToday} / {student.dailyGoalWords} Words
              </span>
            </div>
            <div className="w-full h-4 rounded-full bg-surface-container-high overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all"
                style={{ width: `${goalPct}%` }}
              />
            </div>
          </div>
        </section>

        {openLesson ? (
          <StudentLessonPlayer
            key={openLesson.id}
            token={token}
            student={student}
            activity={openLesson}
            isOffline={isOffline}
            onChooseAnother={() => {
              setOpenLesson(null);
              setActiveTab('activities');
            }}
            onEndSession={() => {
              setOpenLesson(null);
              setActiveTab('home');
            }}
          />
        ) : activeTab === 'activities' ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Student Menu</span>
              </button>
            </div>
            <section className="flex flex-col gap-4">
              <h2 className="font-headline font-bold text-2xl text-on-surface">
                {TAB_EMPTY_STATES.activities.title}
              </h2>
              <StudentLessonBrowser
                lessons={lessons}
                loading={lessonsLoading}
                isOffline={isOffline}
                onOpen={setOpenLesson}
              />
            </section>
          </>
        ) : activeTab === 'rewards' || activeTab === 'plan' || activeTab === 'settings' ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                className="inline-flex items-center gap-2 min-h-[56px] px-6 rounded-full bg-surface-container-low border border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Student Menu</span>
              </button>
            </div>
            <section className="flex flex-col gap-4">
              <h2 className="font-headline font-bold text-2xl text-on-surface">
                {TAB_EMPTY_STATES[activeTab].title}
              </h2>
              {activeTab === 'rewards' ? (
                <StudentRewardsView
                  token={token}
                  studentId={initialStudent.id}
                  onTotalsChange={(stars, badges) =>
                    setStudent((prev) => ({ ...prev, stars, badges }))
                  }
                />
              ) : activeTab === 'plan' ? (
                <StudentLessonPlanView token={token} studentId={initialStudent.id} />
              ) : (
                <AccessibilityPanel role="Student" token={token} studentId={initialStudent.id} />
              )}
            </section>
          </>
        ) : activeTab !== 'home' ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Student Menu</span>
              </button>
            </div>

            <section className="flex flex-col gap-4">
              <h2 className="font-headline font-bold text-2xl text-on-surface">
                {TAB_EMPTY_STATES[activeTab].title}
              </h2>
              <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-3 shadow-sm">
                <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
                  {activeTab === 'practise' ? <Mic className="w-7 h-7" aria-hidden="true" /> : null}
                  {activeTab === 'progress' ? <TrendingUp className="w-7 h-7" aria-hidden="true" /> : null}
                </span>
                <p className="font-headline font-semibold text-lg text-on-surface">
                  {TAB_EMPTY_STATES[activeTab].emptyLabel}
                </p>
              </div>
            ) : (
              <section className="flex flex-col gap-4">
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  {TAB_EMPTY_STATES[activeTab].title}
                </h2>
                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-3 shadow-sm">
                  <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
                    {activeTab === 'activities' ? <Gamepad2 className="w-7 h-7" aria-hidden="true" /> : null}
                    {activeTab === 'practise' ? <Mic className="w-7 h-7" aria-hidden="true" /> : null}
                    {activeTab === 'progress' ? <TrendingUp className="w-7 h-7" aria-hidden="true" /> : null}
                    {activeTab === 'rewards' ? <Trophy className="w-7 h-7" aria-hidden="true" /> : null}
                  </span>
                  <p className="font-headline font-semibold text-lg text-on-surface">
                    {TAB_EMPTY_STATES[activeTab].emptyLabel}
                  </p>
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            {/* Large 4-Tile Navigation Grid */}
            <section
              aria-label="Student learning menu"
              className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-stretch"
            >
              <button
                type="button"
                onClick={() => setActiveTab('activities')}
                className="bg-primary-container border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-primary shrink-0">
                  <Gamepad2 className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-primary-container">
                    My Activities
                  </h2>
                  <p className="font-body text-base text-on-primary-container tabular-nums">
                    {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} waiting
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('practise')}
                className="bg-secondary-container border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-secondary shrink-0">
                  <Mic className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-secondary-container">
                    Practise Pronunciation
                  </h2>
                  <p className="font-body text-base text-on-secondary-container">
                    Listen and say the word
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('progress')}
                className="bg-tertiary-container border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-tertiary shrink-0">
                  <TrendingUp className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-tertiary-container">
                    My Progress
                  </h2>
                  <p className="font-body text-base text-on-tertiary-container">
                    See how much you grew
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('rewards')}
                className="bg-success-container border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-success shrink-0">
                  <Trophy className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-success-container">
                    My Rewards
                  </h2>
                  <p className="font-body text-base text-on-success-container">
                    View your stars &amp; badges
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('plan')}
                className="bg-warning-container border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-warning shrink-0">
                  <ClipboardList className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-warning-container">My Lesson Plan</h2>
                  <p className="font-body text-base text-on-warning-container">What my teacher picked</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="bg-surface-container-low border-2 border-outline-variant rounded-3xl p-7 shadow-sm hover:shadow-md flex items-center gap-5 text-left transition-shadow cursor-pointer"
              >
                <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-secondary shrink-0">
                  <AccessibilityIcon className="w-8 h-8" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-headline font-bold text-2xl text-on-surface">My Settings</h2>
                  <p className="font-body text-base text-on-surface-variant">Text size, colours &amp; sound</p>
                </div>
              </button>
            </section>

            {/* Assigned Activities */}
            <section id="assigned-activities" className="flex flex-col gap-4">
              <h2 className="font-headline font-bold text-xl text-on-surface">
                Assigned Activities
              </h2>
              <StudentLessonBrowser
                lessons={lessons}
                loading={lessonsLoading}
                isOffline={isOffline}
                onOpen={setOpenLesson}
              />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
