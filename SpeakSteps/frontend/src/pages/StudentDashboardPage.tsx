import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  ClipboardList,
  CloudOff,
  Flame,
  Gamepad2,
  LogOut,
  Mic,
  RefreshCw,
  Star,
  TrendingUp,
  Trophy,
  Wifi,
} from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { PracticeSession } from '../components/audio/PracticeSession.tsx';
import {
  BadgeCatalogueSection,
  WeeklyPracticeStreakCard,
} from '../components/rewards/StreakAndBadgeCatalogue.tsx';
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
import {
  OFFLINE_SYNC_CHANGED_EVENT,
  syncPendingAudioAttempts,
} from '../lib/offlineSync.ts';
import type { LearningActivity, PracticeAttempt, StudentProfile } from '../types.ts';

interface StudentDashboardPageProps {
  token: string;
  initialStudent: StudentProfile;
  onLogout: () => void;
}

type StudentTab = 'home' | 'activities' | 'practise' | 'progress' | 'rewards';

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
};

export function StudentDashboardPage({
  token,
  initialStudent,
  onLogout,
}: StudentDashboardPageProps) {
  const [student, setStudent] = useState<StudentProfile>(initialStudent);
  const [className, setClassName] = useState('No class assigned');
  const [activities, setActivities] = useState<LearningActivity[]>([]);
  const [attempts, setAttempts] = useState<PracticeAttempt[]>([]);
  const [activeTab, setActiveTab] = useState<StudentTab>('home');
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [rewardsOverview, setRewardsOverview] = useState<StudentRewardsOverviewDto | null>(
    null,
  );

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

  const refreshPendingCount = useCallback(async () => {
    const remaining = await countPendingAttempts(initialStudent.id).catch(() => 0);
    setPendingCount(remaining);
  }, [initialStudent.id]);

  const handleSyncNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      await refreshPendingCount();
      return;
    }

    setIsSyncing(true);
    try {
      const result = await syncPendingAudioAttempts(token, initialStudent.id);
      setPendingCount(result.remainingCount);

      if (result.latestStudent) {
        setStudent(result.latestStudent);
      }
      if (result.latestRewards) {
        setRewardsOverview(result.latestRewards);
      }

      if (result.syncedCount > 0) {
        setSyncNotice(
          `Synced ${result.syncedCount} offline practice recording${
            result.syncedCount === 1 ? '' : 's'
          }!`,
        );
        await loadDashboard();
      } else if (result.failedCount > 0) {
        setSyncNotice(
          `We couldn't check ${result.failedCount} saved recording${
            result.failedCount === 1 ? '' : 's'
          } right now. Tap Sync Now to try again soon!`,
        );
      }
    } catch {
      await refreshPendingCount();
    } finally {
      setIsSyncing(false);
    }
  }, [initialStudent.id, loadDashboard, refreshPendingCount, token]);

  useEffect(() => {
    let active = true;

    const runSyncAndLoad = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        setIsSyncing(true);
        const result = await syncPendingAudioAttempts(token, initialStudent.id).catch(
          () => ({ syncedCount: 0, failedCount: 0, remainingCount: 0 }),
        );
        if (!active) return;
        setIsSyncing(false);
        setPendingCount(result.remainingCount);
        if ('latestStudent' in result && result.latestStudent) {
          setStudent(result.latestStudent);
        }
        if ('latestRewards' in result && result.latestRewards) {
          setRewardsOverview(result.latestRewards);
        }
        if (result.syncedCount > 0) {
          setSyncNotice(
            `Synced ${result.syncedCount} offline practice recording${
              result.syncedCount === 1 ? '' : 's'
            }!`,
          );
        }
      }
      if (active) {
        await loadDashboard();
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
    const handlePendingChanged = () => {
      void countPendingAttempts(initialStudent.id)
        .then((count) => {
          if (active) setPendingCount(count);
        })
        .catch(() => {});
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(OFFLINE_SYNC_CHANGED_EVENT, handlePendingChanged);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(OFFLINE_SYNC_CHANGED_EVENT, handlePendingChanged);
    };
  }, [initialStudent.id, loadDashboard, token]);

  const prefs = student.preferences;
  const textScaleClass =
    prefs.textSize === 'Extra Large'
      ? 'student-text-xl'
      : prefs.textSize === 'Large (Recommended)'
        ? 'student-text-large'
        : '';

  const rootA11yClass = [
    textScaleClass,
    prefs.highContrast ? 'student-high-contrast' : '',
    prefs.reducedMotion ? 'reduced-motion-mode' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const goalPct =
    student.dailyGoalWords > 0
      ? Math.min(100, Math.round((student.wordsCompletedToday / student.dailyGoalWords) * 100))
      : 0;

  const selectedActivityIndex = selectedActivityId
    ? activities.findIndex((a) => a.id === selectedActivityId)
    : -1;
  const selectedActivity =
    selectedActivityIndex >= 0 ? activities[selectedActivityIndex] : null;
  const hasNextWord =
    selectedActivityIndex >= 0 && selectedActivityIndex < activities.length - 1;

  const handleOpenActivity = useCallback((activityId: string) => {
    setSelectedActivityId(activityId);
    setActiveTab((prev) => (prev === 'activities' ? 'activities' : 'practise'));
  }, []);

  const handleNextWord = useCallback(() => {
    if (selectedActivityIndex >= 0 && selectedActivityIndex < activities.length - 1) {
      setSelectedActivityId(activities[selectedActivityIndex + 1].id);
    } else {
      setSelectedActivityId(null);
    }
  }, [activities, selectedActivityIndex]);

  const handleAttemptCompleted = useCallback(
    (updatedStudent: StudentProfile, updatedRewards: StudentRewardsOverviewDto | null) => {
      setStudent(updatedStudent);
      if (updatedRewards) {
        setRewardsOverview(updatedRewards);
      }
      void saveDashboardCache({
        studentId: updatedStudent.id,
        student: updatedStudent,
        className,
        activities,
        attempts,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    },
    [activities, attempts, className],
  );

  return (
    <div className={`min-h-screen flex flex-col bg-surface text-on-surface ${rootA11yClass}`}>
      {/* Simple Child-Friendly Top Bar */}
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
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

        <div className="flex items-center gap-3 flex-wrap">
          <span
            role="status"
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full border-2 font-headline font-bold text-xs md:text-sm ${
              isOffline
                ? 'bg-warning-container border-warning text-on-warning-container'
                : 'bg-success-container border-success/50 text-on-success-container'
            }`}
          >
            {isOffline ? (
              <>
                <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Offline</span>
              </>
            ) : (
              <>
                <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Online</span>
              </>
            )}
          </span>

          {pendingCount > 0 ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-tertiary-container border-2 border-tertiary/50 text-on-tertiary-container font-headline font-bold text-xs md:text-sm tabular-nums"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  isSyncing && !prefs.reducedMotion ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>{pendingCount} Pending Sync</span>
            </span>
          ) : null}

          {pendingCount > 0 && !isOffline ? (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void handleSyncNow()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-primary text-on-primary border-2 border-on-primary-container font-headline font-bold text-xs md:text-sm shadow-sm hover:opacity-95 disabled:opacity-65 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  isSyncing && !prefs.reducedMotion ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-sm hover:opacity-90 shrink-0 cursor-pointer"
          >
            <LogOut className="w-5 h-5" aria-hidden="true" />
            <span>Log Out</span>
          </button>
        </div>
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
              <div className="w-full flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2.5">
                  <RefreshCw
                    className={`w-5 h-5 text-primary shrink-0 ${
                      isSyncing && !prefs.reducedMotion ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {pendingCount} offline practice recording
                    {pendingCount === 1 ? '' : 's'} waiting to sync.
                  </span>
                </span>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void handleSyncNow()}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-primary text-on-primary font-headline font-bold text-xs hover:opacity-95 disabled:opacity-65 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSyncing && !prefs.reducedMotion ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
                </button>
              </div>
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
              <p className="font-headline font-bold text-xl text-on-surface tabular-nums">
                {rewardsOverview?.earnedBadgesCount ?? student.badges.length} Badges
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                {student.badges.length > 0 ? student.badges.join(', ') : 'No badges earned yet'}
              </p>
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

        {activeTab !== 'home' ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => {
                  setSelectedActivityId(null);
                  setActiveTab('home');
                }}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Student Menu</span>
              </button>
            </div>

            {activeTab === 'rewards' && rewardsOverview ? (
              <div className="flex flex-col gap-6">
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  My Rewards &amp; Weekly Streak
                </h2>
                <WeeklyPracticeStreakCard streak={rewardsOverview.streak} />
                <BadgeCatalogueSection catalogue={rewardsOverview.badgeCatalogue} />
              </div>
            ) : (activeTab === 'practise' || activeTab === 'activities') && selectedActivity ? (
              <PracticeSession
                token={token}
                activity={selectedActivity}
                student={student}
                isOffline={isOffline}
                hasNextWord={hasNextWord}
                onBack={() => setSelectedActivityId(null)}
                onNextWord={handleNextWord}
                onAttemptCompleted={handleAttemptCompleted}
              />
            ) : (activeTab === 'practise' || activeTab === 'activities') &&
              activities.length > 0 ? (
              <section className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h2 className="font-headline font-bold text-2xl text-on-surface">
                    {TAB_EMPTY_STATES[activeTab].title}
                  </h2>
                  <p className="font-body text-base text-on-surface-variant">
                    Tap any word card to listen and practise speaking out loud!
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {activities.map((activity) => (
                    <button
                      key={activity.id}
                      type="button"
                      onClick={() => handleOpenActivity(activity.id)}
                      className="bg-surface-container-lowest border-2 border-outline-variant hover:border-primary rounded-3xl p-6 shadow-sm hover:shadow-md flex flex-col justify-between gap-4 text-left transition-all cursor-pointer"
                    >
                      <div className="flex flex-col gap-2">
                        <span className="self-start inline-flex items-center px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs">
                          {activity.category}
                        </span>
                        <h3 className="font-headline font-bold text-2xl text-on-surface">
                          {activity.word}
                        </h3>
                        {activity.phonetic ? (
                          <p className="font-mono text-sm font-semibold text-primary">
                            {activity.phonetic}
                          </p>
                        ) : null}
                        {activity.exampleSentence ? (
                          <p className="font-body text-sm text-on-surface-variant line-clamp-2">
                            &ldquo;{activity.exampleSentence}&rdquo;
                          </p>
                        ) : null}
                      </div>

                      <span className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl bg-primary-container text-on-primary-container font-headline font-bold text-sm">
                        <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Practise Word</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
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
                    {activities.length} {activities.length === 1 ? 'lesson' : 'lessons'} waiting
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
            </section>

            {/* Assigned Activities */}
            <section id="assigned-activities" className="flex flex-col gap-4">
              <h2 className="font-headline font-bold text-xl text-on-surface">
                Assigned Activities
              </h2>
              {activities.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activities.map((activity) => (
                    <button
                      key={activity.id}
                      type="button"
                      onClick={() => handleOpenActivity(activity.id)}
                      className="bg-surface-container-lowest border-2 border-outline-variant hover:border-primary rounded-3xl p-5 shadow-sm hover:shadow-md flex items-center justify-between gap-4 text-left transition-all cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="font-headline font-bold text-xl text-on-surface truncate">
                          {activity.word}
                        </p>
                        <p className="font-body text-sm text-on-surface-variant truncate">
                          {activity.phonetic || activity.category}
                        </p>
                      </div>
                      <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-primary shrink-0">
                        <Mic className="w-5 h-5" aria-hidden="true" />
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 text-center flex flex-col items-center gap-2 shadow-sm">
                  <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
                    <ClipboardList className="w-6 h-6" aria-hidden="true" />
                  </span>
                  <p className="font-headline font-semibold text-lg text-on-surface">
                    No assigned activities yet
                  </p>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
