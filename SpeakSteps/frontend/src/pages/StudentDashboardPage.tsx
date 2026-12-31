import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Accessibility as AccessibilityIcon,
  ArrowLeft,
  ArrowRight,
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
import { AccessibilityPanel } from '../accessibility/AccessibilityPanel.tsx';
import { useAccessibility } from '../accessibility/AccessibilityProvider.tsx';
import { StudentAccessibilityBridge } from '../accessibility/StudentAccessibilityBridge.tsx';
import type { AccessibilitySettings } from '../accessibility/types.ts';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { PracticeSession } from '../components/audio/PracticeSession.tsx';
import type { PracticeSlotProps } from '../components/pronunciation/PracticeSlot.tsx';
import { StudentLessonBrowser } from '../components/pronunciation/StudentLessonBrowser.tsx';
import { StudentLessonPlayer } from '../components/pronunciation/StudentLessonPlayer.tsx';
import { StudentLessonPlanView } from '../lesson/StudentLessonPlanView.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  countPendingAttempts,
  getDashboardCache,
  saveDashboardCache,
} from '../lib/offlineDb.ts';
import {
  ACTIVITY_TYPE_LABELS,
  PronunciationApiError,
} from '../lib/pronunciationApi.ts';
import {
  OFFLINE_SYNC_CHANGED_EVENT,
  syncPendingAudioAttempts,
} from '../lib/offlineSync.ts';
import { loadStudentLessons } from '../lib/pronunciationOffline.ts';
import { StudentRewardsView } from '../rewards/StudentRewardsView.tsx';
import type {
  LearningActivity,
  PracticeAttempt,
  StudentAccessMethod,
  StudentLessonActivity,
  StudentProfile,
} from '../types.ts';

interface StudentDashboardPageProps {
  token: string;
  initialStudent: StudentProfile;
  accessMethod?: StudentAccessMethod;
  assistedBy?: string;
  onLogout: () => void;
}

type StudentTab =
  | 'home'
  | 'activities'
  | 'practise'
  | 'progress'
  | 'rewards'
  | 'plan'
  | 'settings';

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

function formatAttemptDisplay(clarityLabel: string, feedbackMessage: string) {
  let badge = clarityLabel;
  if (clarityLabel.startsWith('DEMO_ASSESSMENT:')) {
    try {
      const parsed = JSON.parse(clarityLabel.slice('DEMO_ASSESSMENT:'.length)) as {
        assessmentStatus?: string;
        accuracy?: number | null;
      };
      if (typeof parsed.accuracy === 'number') {
        badge = `${parsed.accuracy}% · ${parsed.assessmentStatus ?? 'Assessed'}`;
      } else {
        badge = parsed.assessmentStatus ?? 'Practice';
      }
    } catch {
      badge = 'Practice';
    }
  }
  const message = feedbackMessage.replace(/^\[DEMO\]\s*/i, '');
  return { badge, message };
}

export function StudentDashboardPage({
  token,
  initialStudent,
  accessMethod,
  assistedBy,
  onLogout,
}: StudentDashboardPageProps) {
  const [student, setStudent] = useState<StudentProfile>(initialStudent);
  const [className, setClassName] = useState('No class assigned');
  const [activities, setActivities] = useState<LearningActivity[]>([]);
  const [attempts, setAttempts] = useState<PracticeAttempt[]>([]);
  const [activeTab, setActiveTab] = useState<StudentTab>('home');
  const [assignedTab, setAssignedTab] = useState<'todo' | 'finished'>('todo');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Pronunciation lessons (cached in IndexedDB for offline use).
  const [lessons, setLessons] = useState<StudentLessonActivity[]>([]);
  const [lessonsLoading, setLessonsLoading] = useState(true);
  const [openLesson, setOpenLesson] = useState<StudentLessonActivity | null>(
    null,
  );

  const loadLessons = useCallback(async () => {
    setLessonsLoading(true);
    try {
      const result = await loadStudentLessons(initialStudent.id, token);
      setLessons(result.activities);
      if (result.source === 'cache') setIsOffline(true);
    } catch (err) {
      // Session expired, or the profile was removed: back to sign-in.
      if (err instanceof PronunciationApiError && (err.status === 401 || err.status === 403)) {
        onLogout();
      }
      // Otherwise keep whatever is already on screen.
    } finally {
      setLessonsLoading(false);
    }
  }, [initialStudent.id, onLogout, token]);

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
      const cached = await getDashboardCache(initialStudent.id).catch(
        () => null,
      );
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

    const remaining = await countPendingAttempts(initialStudent.id).catch(
      () => 0,
    );
    setPendingCount(remaining);
  }, [initialStudent.id, token]);

  const refreshPendingCount = useCallback(async () => {
    const remaining = await countPendingAttempts(initialStudent.id).catch(
      () => 0,
    );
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

      if (result.syncedCount > 0) {
        setSyncNotice(
          `Synced ${result.syncedCount} offline practice recording${
            result.syncedCount === 1 ? '' : 's'
          }!`,
        );
        await Promise.all([loadDashboard(), loadLessons()]);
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
  }, [initialStudent.id, loadDashboard, loadLessons, refreshPendingCount, token]);

  useEffect(() => {
    let active = true;

    const runSyncAndLoad = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        setIsSyncing(true);
        const result = await syncPendingAudioAttempts(
          token,
          initialStudent.id,
        ).catch(() => ({ syncedCount: 0, failedCount: 0, remainingCount: 0 }));
        if (!active) return;
        setIsSyncing(false);
        setPendingCount(result.remainingCount);
        if ('latestStudent' in result && result.latestStudent) {
          setStudent(result.latestStudent);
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
      window.removeEventListener(
        OFFLINE_SYNC_CHANGED_EVENT,
        handlePendingChanged,
      );
    };
  }, [initialStudent.id, loadDashboard, loadLessons, token]);

  // The server can come back without the browser firing 'online', so check again now and then.
  useEffect(() => {
    if (!isOffline) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) void Promise.all([loadDashboard(), loadLessons()]);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [isOffline, loadDashboard, loadLessons]);

  const { settings: a11y } = useAccessibility();
  const reducedMotion = a11y.reducedAnimation;

  const { unsolvedLessons, solvedLessons } = useMemo(() => {
    const practisedWords = new Set(
      attempts.map((a) => a.word.trim().toLowerCase()),
    );
    const practisedActivityIds = new Set(attempts.map((a) => a.activityId));
    const todo: StudentLessonActivity[] = [];
    const finished: StudentLessonActivity[] = [];
    for (const lesson of lessons) {
      const isSolved =
        practisedActivityIds.has(lesson.id) ||
        practisedWords.has(lesson.title.trim().toLowerCase());
      if (isSolved) finished.push(lesson);
      else todo.push(lesson);
    }
    return { unsolvedLessons: todo, solvedLessons: finished };
  }, [attempts, lessons]);

  const completedWords = student.wordsCompletedToday ?? 0;
  const totalGoalWords = student.dailyGoalWords > 0 ? student.dailyGoalWords : 3;
  const goalPct =
    totalGoalWords > 0
      ? Math.min(100, Math.round((completedWords / totalGoalWords) * 100))
      : 0;
  const dailyGoalReached = completedWords >= totalGoalWords;
  const currentStreak = student.currentStreak ?? 0;
  const longestStreak = Math.max(student.longestStreak ?? 0, currentStreak);

  const handleOpenPlanActivity = useCallback(
    (activityId: string) => {
      const match = lessons.find((l) => l.id === activityId);
      if (match) {
        setOpenLesson(match);
      } else {
        setActiveTab('activities');
      }
    },
    [lessons],
  );

  const handleAccessibilitySynced = useCallback((next: AccessibilitySettings) => {
    setStudent((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        textSize:
          next.textSize === 'extra-large'
            ? 'Extra Large'
            : next.textSize === 'normal'
              ? 'Standard'
              : 'Large (Recommended)',
        audioSpeed: next.audioSpeed,
        soundEnabled: next.soundEnabled,
        highContrast: next.highContrast,
        reducedMotion: next.reducedAnimation,
        textToSpeechEnabled: next.textToSpeechEnabled,
        preferredAudioMode: next.preferredAudioMode,
        fontScale: next.fontScale,
      },
    }));
  }, []);

  const handleAttemptCompleted = useCallback(
    (updatedStudent: StudentProfile) => {
      setStudent(updatedStudent);
      void saveDashboardCache({
        studentId: updatedStudent.id,
        student: updatedStudent,
        className,
        activities,
        attempts,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void loadDashboard();
      }
    },
    [activities, attempts, className, loadDashboard],
  );

  const handleTotalsChange = useCallback((stars: number, badges: string[]) => {
    setStudent((prev) => {
      if (
        prev.stars === stars &&
        prev.badges.length === badges.length &&
        prev.badges.every((b, i) => b === badges[i])
      ) {
        return prev;
      }
      return { ...prev, stars, badges };
    });
  }, []);

  const renderLessonPracticeSlot = useCallback(
    (slotProps: PracticeSlotProps) => (
      <PracticeSession
        key={`${slotProps.activity.id}:${slotProps.target.id}`}
        token={slotProps.token}
        student={slotProps.student}
        isOffline={slotProps.isOffline}
        hideWordCard
        filterHistoryByWord
        activity={{
          id: slotProps.activity.id,
          word: slotProps.target.targetText,
          category: slotProps.activity.title,
          phonetic: slotProps.target.phonemes.join(' '),
          articulationTip: slotProps.target.articulationGuidance,
          exampleSentence: slotProps.activity.description,
          classIds: [],
          createdBy: '',
        }}
        onAttemptCompleted={(updatedStudent) => {
          const starsDelta = Math.max(0, updatedStudent.stars - student.stars);
          handleAttemptCompleted(updatedStudent);
          slotProps.onAttemptComplete?.({
            targetId: slotProps.target.id,
            starsEarned: starsDelta,
          });
        }}
      />
    ),
    [handleAttemptCompleted, student.stars],
  );

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <StudentAccessibilityBridge token={token} student={initialStudent} />
      {accessMethod === 'TEACHER_ASSISTED' ? (
        <div
          role="status"
          className="bg-tertiary-container text-on-tertiary-container border-b border-outline-variant px-4 md:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="font-headline font-bold text-sm">
            Teacher-Assisted Session{assistedBy ? ` · Guided by ${assistedBy}` : ''}
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-full bg-surface-container-lowest text-on-surface border border-outline-variant font-headline font-bold text-xs hover:opacity-90 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Return to Teacher Portal</span>
          </button>
        </div>
      ) : null}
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
                  isSyncing && !reducedMotion ? 'animate-spin' : ''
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
                  isSyncing && !reducedMotion ? 'animate-spin' : ''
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
                <CloudOff
                  className="w-5 h-5 text-warning shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Offline mode — showing saved lessons.
                  {pendingCount > 0
                    ? ` ${pendingCount} practice attempt${
                        pendingCount === 1 ? '' : 's'
                      } waiting to sync.`
                    : ''}
                </span>
              </>
            ) : pendingCount > 0 ? (
              <div className="w-full flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2.5">
                  <RefreshCw
                    className={`w-5 h-5 text-primary shrink-0 ${
                      isSyncing && !reducedMotion ? 'animate-spin' : ''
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
                      isSyncing && !reducedMotion ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
                </button>
              </div>
            ) : (
              <>
                <RefreshCw
                  className="w-5 h-5 text-success shrink-0"
                  aria-hidden="true"
                />
                <span>{syncNotice}</span>
              </>
            )}
          </div>
        )}

        {/* Stars, Badges, Today's Goal & Daily Goal Streak */}
        <section className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 items-center">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-warning-container text-warning shrink-0">
              <Star className="w-7 h-7 fill-current" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline font-bold text-2xl text-on-surface tabular-nums">
                {student.stars} Stars
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                {student.stars > 0
                  ? 'Keep practising to earn more!'
                  : 'Start practising to earn stars'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-secondary-container text-secondary shrink-0">
              <Award className="w-7 h-7" aria-hidden="true" />
            </span>
            <div>
              <p className="font-headline font-bold text-2xl text-on-surface tabular-nums">
                {student.badges.length}{' '}
                {student.badges.length === 1 ? 'Badge' : 'Badges'}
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

          <div className="flex flex-col gap-2">
            <div className="flex justify-between font-headline font-bold text-sm text-on-surface">
              <span>Today&apos;s Goal</span>
              <span className="tabular-nums">
                {Math.min(completedWords, totalGoalWords)} / {totalGoalWords} Words
              </span>
            </div>
            <div className="w-full h-4 rounded-full bg-surface-container-high overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  dailyGoalReached ? 'bg-success' : 'bg-primary'
                }`}
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <p className="font-body text-xs text-on-surface-variant">
              {dailyGoalReached
                ? 'Daily goal complete! Great work today!'
                : `${Math.max(0, totalGoalWords - completedWords)} more ${totalGoalWords - completedWords === 1 ? 'word' : 'words'} to complete today's goal`}
            </p>
          </div>

          <div className="flex items-center gap-4">
            <span
              className={`inline-flex items-center justify-center w-14 h-14 rounded-full shrink-0 ${
                currentStreak > 0
                  ? 'bg-tertiary-container text-tertiary'
                  : 'bg-surface-container-high text-on-surface-variant'
              }`}
            >
              <Flame
                className={`w-7 h-7 ${currentStreak > 0 ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </span>
            <div>
              <p
                className="font-headline font-bold text-2xl text-on-surface tabular-nums"
                data-testid="daily-streak"
              >
                {currentStreak} {currentStreak === 1 ? 'Day' : 'Days'}
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                Daily Goal Streak
                {longestStreak > 0 ? ` · Best: ${longestStreak}` : ''}
              </p>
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
            renderPracticeSlot={renderLessonPracticeSlot}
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  {TAB_EMPTY_STATES.activities.title}
                </h2>
                <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-1">
                  <button
                    type="button"
                    onClick={() => setAssignedTab('todo')}
                    className={`px-4 py-1.5 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
                      assignedTab === 'todo'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    To Do ({unsolvedLessons.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignedTab('finished')}
                    className={`px-4 py-1.5 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
                      assignedTab === 'finished'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Finished ({solvedLessons.length})
                  </button>
                </div>
              </div>
              <StudentLessonBrowser
                lessons={assignedTab === 'todo' ? unsolvedLessons : solvedLessons}
                loading={lessonsLoading}
                isOffline={isOffline}
                onOpen={setOpenLesson}
              />
            </section>
          </>
        ) : activeTab === 'rewards' ||
          activeTab === 'plan' ||
          activeTab === 'settings' ? (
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
                  onTotalsChange={handleTotalsChange}
                />
              ) : activeTab === 'plan' ? (
                <StudentLessonPlanView
                  token={token}
                  studentId={initialStudent.id}
                  attempts={attempts}
                  onOpenActivity={handleOpenPlanActivity}
                />
              ) : (
                <div className="flex flex-col gap-6">
                  <StudentProfileSettingsCard
                    token={token}
                    student={student}
                    onSaved={(updated) => setStudent(updated)}
                  />
                  <AccessibilityPanel
                    role="Student"
                    token={token}
                    studentId={initialStudent.id}
                    onSettingsChanged={handleAccessibilitySynced}
                  />
                </div>
              )}
            </section>
          </>
        ) : activeTab === 'practise' && lessons.length > 0 ? (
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
            <section className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  {TAB_EMPTY_STATES.practise.title}
                </h2>
                <p className="font-body text-base text-on-surface-variant">
                  Tap any word assigned by your teacher to listen and practise speaking out loud!
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {lessons.map((lesson) => {
                  const isSolved = solvedLessons.some((s) => s.id === lesson.id);
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => setOpenLesson(lesson)}
                      className={`border-2 rounded-3xl p-6 shadow-sm hover:shadow-md flex flex-col justify-between gap-4 text-left transition-all cursor-pointer ${
                        isSolved
                          ? 'bg-success-container/20 border-success'
                          : 'bg-surface-container-lowest border-outline-variant hover:border-primary'
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs">
                            {ACTIVITY_TYPE_LABELS[lesson.activityType] ?? lesson.activityType}
                          </span>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-headline font-bold text-xs ${
                              isSolved
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-warning-container text-on-warning-container'
                            }`}
                          >
                            {isSolved ? 'Solved' : 'Not Solved'}
                          </span>
                        </div>
                        <h3 className="font-headline font-bold text-2xl text-on-surface">
                          {lesson.title}
                        </h3>
                        {lesson.description ? (
                          <p className="font-body text-sm text-on-surface-variant line-clamp-2">
                            {lesson.description}
                          </p>
                        ) : null}
                      </div>

                      <span className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl bg-primary-container text-on-primary-container font-headline font-bold text-sm">
                        <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Practise Word</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        ) : activeTab === 'progress' ? (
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

            <section className="flex flex-col gap-6">
              <h2 className="font-headline font-bold text-2xl text-on-surface">
                My Progress
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-5 flex items-center gap-4 shadow-sm">
                  <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-primary shrink-0">
                    <Mic className="w-6 h-6" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-headline font-extrabold text-2xl text-on-surface tabular-nums">
                      {attempts.length}
                    </p>
                    <p className="font-body text-sm text-on-surface-variant">
                      Practice {attempts.length === 1 ? 'Try' : 'Tries'}
                    </p>
                  </div>
                </div>

                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-5 flex items-center gap-4 shadow-sm">
                  <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-tertiary-container text-tertiary shrink-0">
                    <TrendingUp className="w-6 h-6" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-headline font-extrabold text-2xl text-on-surface tabular-nums">
                      {lessons.length > 0
                        ? `${solvedLessons.length} / ${lessons.length}`
                        : new Set(attempts.map((a) => a.word.trim().toLowerCase())).size}
                    </p>
                    <p className="font-body text-sm text-on-surface-variant">
                      Words Solved
                    </p>
                  </div>
                </div>

                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-5 flex items-center gap-4 shadow-sm">
                  <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-warning-container text-warning shrink-0">
                    <Star className="w-6 h-6 fill-current" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-headline font-extrabold text-2xl text-on-surface tabular-nums">
                      {student.stars}
                    </p>
                    <p className="font-body text-sm text-on-surface-variant">
                      Total Stars
                    </p>
                  </div>
                </div>
              </div>

              {lessons.length > 0 ? (
                <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-headline font-bold text-lg text-on-surface">
                      My Words ({lessons.length})
                    </h3>
                    <div className="flex items-center gap-3 text-xs font-headline font-bold">
                      <span className="inline-flex items-center px-3 py-1 rounded-full bg-success-container text-on-success-container">
                        Solved: {solvedLessons.length}
                      </span>
                      <span className="inline-flex items-center px-3 py-1 rounded-full bg-warning-container text-on-warning-container">
                        Not Solved: {unsolvedLessons.length}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {lessons.map((lesson) => {
                      const wordAttempts = attempts.filter(
                        (a) =>
                          a.activityId === lesson.id ||
                          a.word.trim().toLowerCase() === lesson.title.trim().toLowerCase(),
                      );
                      const isSolved = wordAttempts.length > 0;
                      const wordTotalStars = wordAttempts.reduce(
                        (sum, a) => sum + a.starsEarned,
                        0,
                      );
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => setOpenLesson(lesson)}
                          className={`text-left rounded-2xl border-2 p-4 flex flex-col gap-2 transition-colors cursor-pointer ${
                            isSolved
                              ? 'border-success bg-success-container/30 hover:bg-success-container/50'
                              : 'border-warning bg-warning-container/30 hover:bg-warning-container/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-headline font-bold text-base text-on-surface truncate">
                              {lesson.title}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full font-headline font-bold text-[11px] shrink-0 ${
                                isSolved
                                  ? 'bg-success-container text-on-success-container'
                                  : 'bg-warning-container text-on-warning-container'
                              }`}
                            >
                              {isSolved ? 'Solved' : 'Not Solved'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant font-body">
                            <span>
                              {isSolved
                                ? `${wordAttempts.length} ${wordAttempts.length === 1 ? 'try' : 'tries'}`
                                : 'Tap to practise'}
                            </span>
                            {wordTotalStars > 0 ? (
                              <span className="inline-flex items-center gap-1 font-headline font-bold text-warning">
                                {wordTotalStars} <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4 shadow-sm">
                <h3 className="font-headline font-bold text-lg text-on-surface">
                  Recent Practice History
                </h3>
                {attempts.length === 0 ? (
                  <p className="font-body text-base text-on-surface-variant">
                    No practice tries yet — tap &ldquo;Practise Pronunciation&rdquo; to start!
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {attempts.map((att) => {
                      const display = formatAttemptDisplay(att.clarityLabel, att.feedbackMessage);
                      return (
                        <li
                          key={att.id}
                          className="rounded-2xl border border-outline-variant bg-surface-container-low px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-headline font-bold text-base text-on-surface">
                                {att.word}
                              </span>
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs">
                                {display.badge}
                              </span>
                            </div>
                            <p className="font-body text-sm text-on-surface-variant mt-1">
                              {display.message}
                            </p>
                            <p className="font-body text-xs text-on-surface-variant mt-1">
                              {new Date(att.createdAt).toLocaleString(undefined, {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 font-headline font-extrabold text-base text-warning tabular-nums shrink-0">
                            +{att.starsEarned} <Star className="w-4 h-4 fill-current" aria-hidden="true" />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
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
                  {activeTab === 'practise' ? (
                    <Mic className="w-7 h-7" aria-hidden="true" />
                  ) : null}
                </span>
                <p className="font-headline font-semibold text-lg text-on-surface">
                  {TAB_EMPTY_STATES[activeTab].emptyLabel}
                </p>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Large 6-Tile Navigation Grid */}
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
                    {unsolvedLessons.length}{' '}
                    {unsolvedLessons.length === 1 ? 'lesson' : 'lessons'} waiting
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
                  <h2 className="font-headline font-bold text-2xl text-on-warning-container">
                    My Lesson Plan
                  </h2>
                  <p className="font-body text-base text-on-warning-container">
                    What my teacher picked
                  </p>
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
                  <h2 className="font-headline font-bold text-2xl text-on-surface">
                    My Settings
                  </h2>
                  <p className="font-body text-base text-on-surface-variant">
                    Text size, colours &amp; sound
                  </p>
                </div>
              </button>
            </section>

            {/* Assigned Activities */}
            <section id="assigned-activities" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline font-bold text-xl text-on-surface">
                  Assigned Activities
                </h2>
                <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-1">
                  <button
                    type="button"
                    onClick={() => setAssignedTab('todo')}
                    className={`px-4 py-1.5 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
                      assignedTab === 'todo'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    To Do ({unsolvedLessons.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignedTab('finished')}
                    className={`px-4 py-1.5 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
                      assignedTab === 'finished'
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Finished ({solvedLessons.length})
                  </button>
                </div>
              </div>
              <StudentLessonBrowser
                lessons={assignedTab === 'todo' ? unsolvedLessons : solvedLessons}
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

function StudentProfileSettingsCard({
  token,
  student,
  onSaved,
}: {
  token: string;
  student: StudentProfile;
  onSaved: (updated: StudentProfile) => void;
}) {
  const [fullName, setFullName] = useState(student.fullName || '');
  const [age, setAge] = useState(student.age ? String(student.age) : '');
  const [email, setEmail] = useState(student.personalEmail || '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<{ student: StudentProfile }>(
        '/api/student/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: fullName.trim(),
            age: age.trim() ? Number.parseInt(age.trim(), 10) : null,
            personalEmail: email.trim(),
          }),
        },
        token,
      );
      onSaved(res.student);
      setMessage('Profile saved!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4"
    >
      <div>
        <h3 className="font-headline font-bold text-lg text-on-surface">
          My Profile
        </h3>
        <p className="font-body text-sm text-on-surface-variant">
          Only your teacher or admin can change your 4-digit PIN. Save your details here so the admin can help if you forget your PIN.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="flex flex-col gap-1">
          <span className="font-headline font-bold text-xs text-on-surface">Full Name</span>
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Enter your full name"
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant text-base"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-headline font-bold text-xs text-on-surface">Age</span>
          <input
            type="number"
            min={1}
            max={120}
            value={age}
            onChange={(e) => setAge(e.target.value)}
            placeholder="e.g. 7"
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant text-base"
          />
        </label>
      </div>
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
        <label className="flex-1 flex flex-col gap-1">
          <span className="font-headline font-bold text-xs text-on-surface">Personal Email (For PIN Reset)</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="e.g. parent.or.student@gmail.com"
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant text-base"
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[48px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60 shrink-0"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </div>
      {message ? (
        <p role="status" className="font-body text-sm text-success">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="font-body text-sm text-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
