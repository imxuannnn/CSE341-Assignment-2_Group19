import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudOff,
  History,
  Lightbulb,
  Loader2,
  Play,
  Square,
  Star,
  Volume2,
} from 'lucide-react';
import {
  fetchAssessmentAttempt,
  fetchAssessmentHistory,
  fetchRecordingBlobUrl,
} from '../../lib/assessmentApi.ts';
import {
  getPendingAudioAttempts,
  type PendingAudioAttempt,
} from '../../lib/offlineDb.ts';
import {
  buildLocalPendingAttemptDto,
  OFFLINE_SYNC_CHANGED_EVENT,
  submitAudioPronunciationAttempt,
} from '../../lib/offlineSync.ts';
import type { StudentRewardsOverviewDto } from '../../lib/rewardsApi.ts';
import type {
  AssessmentAttemptResponseDto,
  LearningActivity,
  StudentProfile,
} from '../../types.ts';
import {
  AssessmentFeedback,
  type FeedbackDisplayStatus,
} from './AssessmentFeedback.tsx';
import {
  AudioRecorder,
  type RecordedAudioPayload,
} from './AudioRecorder.tsx';
import { RecordingPlayback } from './RecordingPlayback.tsx';

export type PracticeActivity = LearningActivity & {
  referenceAudioUrl?: string | null;
};

export interface PracticeSessionProps {
  token: string;
  activity: PracticeActivity;
  student: StudentProfile;
  isOffline?: boolean;
  hasNextWord?: boolean;
  hideWordCard?: boolean;
  filterHistoryByWord?: boolean;
  onBack?: () => void;
  onNextWord?: () => void;
  onAttemptCompleted?: (
    student: StudentProfile,
    rewards: StudentRewardsOverviewDto | null,
  ) => void;
}

type SessionStage = 'record' | 'playback' | 'submitting' | 'result';

interface DisplayHistoryItem {
  attempt: AssessmentAttemptResponseDto;
  localAudioBlob?: Blob;
}

function createClientAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getSpeechRateFromPref(
  audioSpeed: StudentProfile['preferences']['audioSpeed'],
): number {
  if (audioSpeed === 'Normal Pace (1.0x)') return 1.0;
  return 0.85;
}

function formatNumericScore(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return '—';
  }
  return `${Math.round(score)}%`;
}

function formatDurationSeconds(durationMs: number | null | undefined): string {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs <= 0) {
    return '—';
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function getSoftChipClasses(score: number | null): string {
  if (score === null) {
    return 'bg-tertiary-container text-on-tertiary-container border-tertiary/40';
  }
  if (score >= 80) {
    return 'bg-success-container text-on-success-container border-success/50';
  }
  if (score >= 60) {
    return 'bg-warning-container text-on-warning-container border-warning/50';
  }
  return 'bg-tertiary-container text-on-tertiary-container border-tertiary/50';
}

function formatAttemptTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getHistoryStatusBadge(attempt: AssessmentAttemptResponseDto): {
  label: string;
  className: string;
  isPendingSync: boolean;
} {
  if (attempt.attemptStatus === 'Pending Sync') {
    return {
      label:
        attempt.syncStatus === 'FAILED'
          ? 'Pending Sync (Retry)'
          : 'Pending Sync',
      className:
        'bg-tertiary-container text-on-tertiary-container border-tertiary/40',
      isPendingSync: true,
    };
  }
  switch (attempt.assessmentStatus) {
    case 'Assessed':
      return {
        label: 'Assessed',
        className:
          'bg-success-container text-on-success-container border-success/40',
        isPendingSync: false,
      };
    case 'Pending Assessment':
      return {
        label: 'Checking',
        className:
          'bg-primary-container text-on-primary-container border-primary/40',
        isPendingSync: false,
      };
    case 'Inconclusive':
      return {
        label: 'Try Again',
        className:
          'bg-warning-container text-on-warning-container border-warning/40',
        isPendingSync: false,
      };
    case 'Failed':
      return {
        label: 'Not Checked',
        className:
          'bg-secondary-container text-on-secondary-container border-secondary/40',
        isPendingSync: false,
      };
    default:
      return {
        label: attempt.assessmentStatus,
        className:
          'bg-surface-container-high text-on-surface-variant border-outline-variant',
        isPendingSync: false,
      };
  }
}

export function PracticeSession({
  token,
  activity,
  student,
  isOffline = false,
  hasNextWord = false,
  hideWordCard = false,
  filterHistoryByWord = false,
  onBack,
  onNextWord,
  onAttemptCompleted,
}: PracticeSessionProps) {
  const reducedMotion = student.preferences.reducedMotion;

  const [stage, setStage] = useState<SessionStage>('record');
  const [recording, setRecording] = useState<RecordedAudioPayload | null>(null);
  const [clientAttemptId, setClientAttemptId] = useState<string | null>(null);
  const [feedbackStatus, setFeedbackStatus] =
    useState<FeedbackDisplayStatus>('Pending Assessment');
  const [latestAttempt, setLatestAttempt] =
    useState<AssessmentAttemptResponseDto | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reference audio state
  const [isPlayingReference, setIsPlayingReference] = useState(false);
  const referenceAudioRef = useRef<HTMLAudioElement | null>(null);

  // Past tries history state (server synced + local IndexedDB Pending Sync)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<
    AssessmentAttemptResponseDto[]
  >([]);
  const [pendingLocalItems, setPendingLocalItems] = useState<
    PendingAudioAttempt[]
  >([]);

  // History recording replay state (with strict URL.revokeObjectURL cleanup)
  const [playingAttemptId, setPlayingAttemptId] = useState<string | null>(null);
  const [loadingAudioAttemptId, setLoadingAudioAttemptId] = useState<
    string | null
  >(null);
  const historyAudioRef = useRef<HTMLAudioElement | null>(null);
  const historyBlobUrlMapRef = useRef<Map<string, string>>(new Map());

  // Expandable past-try details state (lazy-loaded via fetchAssessmentAttempt when needed)
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);
  const [attemptDetailsMap, setAttemptDetailsMap] = useState<
    Record<string, AssessmentAttemptResponseDto>
  >({});
  const [loadingDetailAttemptId, setLoadingDetailAttemptId] = useState<
    string | null
  >(null);
  const [detailErrorMap, setDetailErrorMap] = useState<Record<string, string>>({});

  const stopReferenceAudio = useCallback(() => {
    if (referenceAudioRef.current) {
      referenceAudioRef.current.pause();
      referenceAudioRef.current.currentTime = 0;
      referenceAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingReference(false);
  }, []);

  const stopHistoryPlayback = useCallback(() => {
    if (historyAudioRef.current) {
      historyAudioRef.current.pause();
      historyAudioRef.current = null;
    }
    setPlayingAttemptId(null);
  }, []);

  const revokeAllHistoryBlobUrls = useCallback(() => {
    for (const url of historyBlobUrlMapRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    historyBlobUrlMapRef.current.clear();
  }, []);

  const loadLocalPendingHistory = useCallback(async () => {
    try {
      const pending = await getPendingAudioAttempts(student.id, activity.id);
      // Show newest local recordings first
      setPendingLocalItems(
        pending.slice().sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
      );
    } catch {
      setPendingLocalItems([]);
    }
  }, [activity.id, student.id]);

  const loadServerHistory = useCallback(async () => {
    if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetchAssessmentHistory(token, activity.id);
      setHistoryItems(res.attempts ?? []);
    } catch (err) {
      setHistoryError(
        err instanceof Error
          ? err.message
          : 'Unable to load your past tries right now.',
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [activity.id, isOffline, token]);

  const refreshAllHistory = useCallback(async () => {
    await Promise.all([loadLocalPendingHistory(), loadServerHistory()]);
  }, [loadLocalPendingHistory, loadServerHistory]);

  // Reset session cleanly whenever the chosen activity changes
  useEffect(() => {
    stopReferenceAudio();
    stopHistoryPlayback();
    revokeAllHistoryBlobUrls();
    setStage('record');
    setRecording(null);
    setClientAttemptId(null);
    setLatestAttempt(null);
    setSubmitError(null);
    setFeedbackStatus('Pending Assessment');
    setHistoryItems([]);
    setPendingLocalItems([]);
    setExpandedAttemptId(null);
    setAttemptDetailsMap({});
    setLoadingDetailAttemptId(null);
    setDetailErrorMap({});
    void refreshAllHistory();
  }, [
    activity.id,
    activity.word,
    refreshAllHistory,
    revokeAllHistoryBlobUrls,
    stopHistoryPlayback,
    stopReferenceAudio,
  ]);

  // Refresh My Past Tries whenever background or manual offline sync completes
  useEffect(() => {
    const handleSyncChange = () => {
      void refreshAllHistory();
    };
    window.addEventListener(OFFLINE_SYNC_CHANGED_EVENT, handleSyncChange);
    return () => {
      window.removeEventListener(OFFLINE_SYNC_CHANGED_EVENT, handleSyncChange);
    };
  }, [refreshAllHistory]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      stopReferenceAudio();
      stopHistoryPlayback();
      revokeAllHistoryBlobUrls();
    };
  }, [revokeAllHistoryBlobUrls, stopHistoryPlayback, stopReferenceAudio]);

  // Merge local Pending Sync items above server history (deduplicated by clientAttemptId)
  const mergedHistoryItems: DisplayHistoryItem[] = useMemo(() => {
    const normalizedWord = activity.word.trim().toLowerCase();
    const matchesTargetWord = (wordValue: string) =>
      !filterHistoryByWord || wordValue.trim().toLowerCase() === normalizedWord;

    const filteredServer = historyItems.filter((item) =>
      matchesTargetWord(item.targetText),
    );
    const syncedClientIds = new Set(
      filteredServer
        .map((item) => item.clientAttemptId)
        .filter((id): id is string => Boolean(id)),
    );

    const localEntries: DisplayHistoryItem[] = pendingLocalItems
      .filter((local) => !syncedClientIds.has(local.id) && matchesTargetWord(local.word))
      .map((local) => ({
        attempt: buildLocalPendingAttemptDto(local),
        localAudioBlob: local.audioBlob,
      }));

    const serverEntries: DisplayHistoryItem[] = filteredServer.map((attempt) => ({
      attempt,
    }));

    return [...localEntries, ...serverEntries];
  }, [activity.word, filterHistoryByWord, historyItems, pendingLocalItems]);

  const handleListenReference = useCallback(() => {
    if (isPlayingReference) {
      stopReferenceAudio();
      return;
    }

    stopHistoryPlayback();
    const playbackRate = getSpeechRateFromPref(student.preferences.audioSpeed);

    if (activity.referenceAudioUrl) {
      const audio = new Audio(activity.referenceAudioUrl);
      audio.playbackRate = playbackRate;
      referenceAudioRef.current = audio;
      setIsPlayingReference(true);

      audio.onended = () => {
        referenceAudioRef.current = null;
        setIsPlayingReference(false);
      };
      audio.onerror = () => {
        referenceAudioRef.current = null;
        setIsPlayingReference(false);
      };

      void audio.play().catch(() => {
        referenceAudioRef.current = null;
        setIsPlayingReference(false);
      });
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(activity.word);
      utterance.lang = 'en-US';
      utterance.rate = playbackRate;
      if (student.preferences.audioSpeed === 'Gentle Pitch + Slow') {
        utterance.pitch = 1.05;
      }
      utterance.onstart = () => setIsPlayingReference(true);
      utterance.onend = () => setIsPlayingReference(false);
      utterance.onerror = () => setIsPlayingReference(false);
      setIsPlayingReference(true);
      window.speechSynthesis.speak(utterance);
    }
  }, [
    activity.referenceAudioUrl,
    activity.word,
    isPlayingReference,
    stopHistoryPlayback,
    stopReferenceAudio,
    student.preferences.audioSpeed,
  ]);

  const handleRecordingComplete = useCallback((payload: RecordedAudioPayload) => {
    setRecording(payload);
    setClientAttemptId(createClientAttemptId());
    setLatestAttempt(null);
    setSubmitError(null);
    setStage('playback');
  }, []);

  const handleDiscardRecording = useCallback(() => {
    setRecording(null);
    setClientAttemptId(null);
    setLatestAttempt(null);
    setSubmitError(null);
    setStage('record');
  }, []);

  const handleSubmitRecording = useCallback(async () => {
    if (!recording) return;
    stopReferenceAudio();
    stopHistoryPlayback();

    const activeClientId = clientAttemptId ?? createClientAttemptId();
    if (!clientAttemptId) {
      setClientAttemptId(activeClientId);
    }

    setStage('submitting');
    setFeedbackStatus('Pending Assessment');
    setSubmitError(null);

    try {
      const result = await submitAudioPronunciationAttempt({
        token,
        studentId: student.id,
        activityId: activity.id,
        word: activity.word,
        phonetic: activity.phonetic || undefined,
        locale: 'en-US',
        audioBlob: recording.blob,
        mimeType: recording.blob.type || 'audio/wav',
        durationMs: recording.durationMs,
        recordedAt: recording.recordedAt,
        clientAttemptId: activeClientId,
      });

      if (result.queuedOffline) {
        setLatestAttempt(result.attempt);
        setFeedbackStatus('Pending Sync');
        setStage('result');
        await loadLocalPendingHistory();
        return;
      }

      const { response } = result;
      const nextStatus: FeedbackDisplayStatus =
        response.attempt.attemptStatus === 'Pending Sync'
          ? 'Pending Sync'
          : response.attempt.assessmentStatus === 'Assessed'
            ? 'Assessed'
            : response.attempt.assessmentStatus === 'Inconclusive'
              ? 'Inconclusive'
              : response.attempt.assessmentStatus === 'Pending Assessment'
                ? 'Pending Assessment'
                : 'Failed';

      setLatestAttempt(response.attempt);
      setFeedbackStatus(nextStatus);
      setStage('result');

      if (onAttemptCompleted && response.student) {
        onAttemptCompleted(response.student, response.rewards);
      }

      await refreshAllHistory();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "We couldn't check your voice right now. Please tap retry!";
      setSubmitError(message);
      setFeedbackStatus('Failed');
      setStage('result');
    }
  }, [
    activity.id,
    activity.word,
    clientAttemptId,
    loadLocalPendingHistory,
    onAttemptCompleted,
    recording,
    refreshAllHistory,
    stopHistoryPlayback,
    stopReferenceAudio,
    student.id,
    token,
  ]);

  const handleToggleAttemptDetails = useCallback(
    async (entry: DisplayHistoryItem) => {
      const attemptId = entry.attempt.attemptId;
      if (expandedAttemptId === attemptId) {
        setExpandedAttemptId(null);
        return;
      }

      setExpandedAttemptId(attemptId);

      // Local Pending Sync attempts already have all metadata locally
      if (entry.localAudioBlob || entry.attempt.attemptStatus === 'Pending Sync') {
        return;
      }

      // Already cached or already has word/phoneme scores on the history list item
      const hasScores =
        entry.attempt.wordScores.length > 0 || entry.attempt.phonemeScores.length > 0;
      if (attemptDetailsMap[attemptId] || hasScores) {
        return;
      }

      if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return;
      }

      setLoadingDetailAttemptId(attemptId);
      setDetailErrorMap((prev) => {
        if (!(attemptId in prev)) return prev;
        const next = { ...prev };
        delete next[attemptId];
        return next;
      });

      try {
        const res = await fetchAssessmentAttempt(token, attemptId);
        if (res.attempt) {
          setAttemptDetailsMap((prev) => ({
            ...prev,
            [attemptId]: res.attempt,
          }));
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load full score breakdown right now.';
        setDetailErrorMap((prev) => ({
          ...prev,
          [attemptId]: message,
        }));
      } finally {
        setLoadingDetailAttemptId((prev) => (prev === attemptId ? null : prev));
      }
    },
    [attemptDetailsMap, expandedAttemptId, isOffline, token],
  );

  const handleReplayHistoryAttempt = useCallback(
    async (entry: DisplayHistoryItem) => {
      const attemptId = entry.attempt.attemptId;
      if (playingAttemptId === attemptId) {
        stopHistoryPlayback();
        return;
      }

      stopReferenceAudio();
      stopHistoryPlayback();

      try {
        let blobUrl = historyBlobUrlMapRef.current.get(attemptId);
        if (!blobUrl) {
          if (entry.localAudioBlob) {
            blobUrl = URL.createObjectURL(entry.localAudioBlob);
            historyBlobUrlMapRef.current.set(attemptId, blobUrl);
          } else {
            setLoadingAudioAttemptId(attemptId);
            blobUrl = await fetchRecordingBlobUrl(token, attemptId);
            historyBlobUrlMapRef.current.set(attemptId, blobUrl);
          }
        }

        const audio = new Audio(blobUrl);
        historyAudioRef.current = audio;
        setPlayingAttemptId(attemptId);

        audio.onended = () => {
          historyAudioRef.current = null;
          setPlayingAttemptId(null);
        };
        audio.onerror = () => {
          historyAudioRef.current = null;
          setPlayingAttemptId(null);
        };

        await audio.play();
      } catch {
        setPlayingAttemptId(null);
      } finally {
        setLoadingAudioAttemptId(null);
      }
    },
    [playingAttemptId, stopHistoryPlayback, stopReferenceAudio, token],
  );

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Top Bar Back Button */}
      {onBack ? (
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-surface-container-low border-2 border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Choose Another Word</span>
          </button>

          <span className="inline-flex items-center px-4 py-1.5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs">
            {activity.category}
          </span>
        </div>
      ) : null}

      {/* 1. Target Word Card + Listen to Reference (hidden when embedded in StudentLessonPlayer) */}
      {!hideWordCard ? (
        <section className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="flex flex-col gap-2">
              <span className="font-headline font-bold text-xs uppercase tracking-wider text-primary">
                Word to Practise
              </span>
              <h2 className="font-headline font-bold text-4xl md:text-5xl text-on-surface tracking-tight">
                {activity.word}
              </h2>
              {activity.phonetic ? (
                <p className="font-mono font-semibold text-lg md:text-xl text-primary">
                  {activity.phonetic}
                </p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleListenReference}
              aria-label={
                isPlayingReference
                  ? `Stop listening to ${activity.word}`
                  : `Listen to reference pronunciation for ${activity.word}`
              }
              className="inline-flex items-center justify-center gap-3 min-h-[60px] px-7 py-3.5 rounded-2xl bg-tertiary-container text-on-tertiary-container border-2 border-tertiary font-headline font-bold text-base md:text-lg shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-tertiary/30 shrink-0 cursor-pointer"
            >
              {isPlayingReference ? (
                <>
                  <Square
                    className="w-5 h-5 fill-current shrink-0"
                    aria-hidden="true"
                  />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-6 h-6 shrink-0" aria-hidden="true" />
                  <span>Listen to Reference</span>
                </>
              )}
            </button>
          </div>

          {/* Example Sentence & Articulation Tip */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activity.exampleSentence ? (
              <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-1">
                <span className="font-headline font-bold text-xs uppercase tracking-wide text-on-surface-variant">
                  Example Sentence
                </span>
                <p className="font-body text-base text-on-surface leading-relaxed">
                  &ldquo;{activity.exampleSentence}&rdquo;
                </p>
              </div>
            ) : null}

            {activity.articulationTip ? (
              <div className="rounded-2xl bg-primary-container/50 border border-primary/30 p-4 flex items-start gap-3">
                <Lightbulb
                  className="w-5 h-5 text-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-1">
                  <span className="font-headline font-bold text-xs uppercase tracking-wide text-primary">
                    Speaking Tip
                  </span>
                  <p className="font-body text-sm md:text-base text-on-surface leading-relaxed">
                    {activity.articulationTip}
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 2. Audio Recording -> Playback -> Assessment Feedback Loop */}
      {stage === 'record' ? (
        <AudioRecorder
          targetWord={activity.word}
          reducedMotion={reducedMotion}
          onRecordingComplete={handleRecordingComplete}
        />
      ) : null}

      {stage === 'playback' && recording ? (
        <RecordingPlayback
          audioBlob={recording.blob}
          durationMs={recording.durationMs}
          targetWord={activity.word}
          onDiscard={handleDiscardRecording}
          onSubmit={() => void handleSubmitRecording()}
        />
      ) : null}

      {stage === 'submitting' ? (
        <AssessmentFeedback
          status="Pending Assessment"
          reducedMotion={reducedMotion}
          onTryAgain={handleDiscardRecording}
        />
      ) : null}

      {stage === 'result' ? (
        <AssessmentFeedback
          status={feedbackStatus}
          attempt={latestAttempt}
          feedback={latestAttempt?.feedback}
          errorMessage={submitError}
          reducedMotion={reducedMotion}
          onTryAgain={handleDiscardRecording}
          onRetrySubmit={
            feedbackStatus === 'Failed' && recording
              ? () => void handleSubmitRecording()
              : undefined
          }
          onNextWord={onNextWord}
          hasNextWord={hasNextWord}
        />
      ) : null}

      {/* 3. Collapsible "My Past Tries" History Section */}
      <section className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl overflow-hidden shadow-sm">
        <button
          type="button"
          onClick={() => setHistoryOpen((prev) => !prev)}
          aria-expanded={historyOpen}
          className="w-full min-h-[56px] px-6 py-4 flex items-center justify-between gap-3 bg-surface-container-low hover:bg-surface-container font-headline font-bold text-base md:text-lg text-on-surface cursor-pointer"
        >
          <span className="inline-flex items-center gap-3">
            <History className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <span>My Past Tries</span>
            <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-2.5 rounded-full bg-primary-container text-on-primary-container text-xs font-bold tabular-nums">
              {mergedHistoryItems.length}
            </span>
          </span>
          {historyOpen ? (
            <ChevronUp
              className="w-5 h-5 text-on-surface-variant shrink-0"
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className="w-5 h-5 text-on-surface-variant shrink-0"
              aria-hidden="true"
            />
          )}
        </button>

        {historyOpen ? (
          <div className="p-5 border-t border-outline-variant flex flex-col gap-3">
            {historyLoading && mergedHistoryItems.length === 0 ? (
              <div className="py-6 flex items-center justify-center gap-2 text-sm font-headline font-semibold text-on-surface-variant">
                <Loader2
                  className={`w-5 h-5 text-primary ${reducedMotion ? '' : 'animate-spin'}`}
                  aria-hidden="true"
                />
                <span>Loading your past tries...</span>
              </div>
            ) : historyError && mergedHistoryItems.length === 0 ? (
              <p className="py-4 text-center font-body text-sm text-on-surface-variant">
                {historyError}
              </p>
            ) : mergedHistoryItems.length === 0 ? (
              <p className="py-6 text-center font-body text-base text-on-surface-variant">
                No past tries for &ldquo;{activity.word}&rdquo; yet. Tap the
                microphone above to record your first try!
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {mergedHistoryItems.map((entry) => {
                  const { attempt: item, localAudioBlob } = entry;
                  const statusBadge = getHistoryStatusBadge(item);
                  const isPlayingThis = playingAttemptId === item.attemptId;
                  const isLoadingThis = loadingAudioAttemptId === item.attemptId;
                  const isExpanded = expandedAttemptId === item.attemptId;
                  const isLoadingDetail = loadingDetailAttemptId === item.attemptId;
                  const detailError = detailErrorMap[item.attemptId];
                  const detail = attemptDetailsMap[item.attemptId] ?? item;
                  const isPendingSyncItem =
                    Boolean(localAudioBlob) || item.attemptStatus === 'Pending Sync';
                  const hasRecording =
                    Boolean(localAudioBlob) || Boolean(item.audioUrl);

                  return (
                    <li
                      key={item.attemptId}
                      className="rounded-2xl border border-outline-variant bg-surface-container-low overflow-hidden"
                    >
                      <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border text-xs font-headline font-bold ${statusBadge.className}`}
                            >
                              {statusBadge.isPendingSync ? (
                                <CloudOff
                                  className="w-3.5 h-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : null}
                              <span>{statusBadge.label}</span>
                            </span>

                            {item.assessmentStatus === 'Assessed' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-headline font-bold text-warning">
                                <Star
                                  className="w-3.5 h-3.5 fill-current"
                                  aria-hidden="true"
                                />
                                <span className="tabular-nums">
                                  {item.feedback.starsEarned}{' '}
                                  {item.feedback.starsEarned === 1
                                    ? 'star'
                                    : 'stars'}
                                </span>
                              </span>
                            ) : null}

                            {item.accuracyScore !== null ? (
                              <span className="text-xs font-mono font-semibold text-on-surface-variant tabular-nums">
                                {Math.round(item.accuracyScore)}%
                              </span>
                            ) : null}
                          </div>

                          <p className="inline-flex items-center gap-1.5 text-xs font-body text-on-surface-variant">
                            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{formatAttemptTimestamp(item.recordedAt)}</span>
                            {localAudioBlob ? (
                              <span>· Saved on this tablet</span>
                            ) : null}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleAttemptDetails(entry)}
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? 'Hide attempt details'
                                : 'Show attempt details'
                            }
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-surface-container-lowest border-2 border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-surface-container cursor-pointer"
                          >
                            <span>Details</span>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                            )}
                          </button>

                          {hasRecording ? (
                            <button
                              type="button"
                              disabled={isLoadingThis}
                              onClick={() => void handleReplayHistoryAttempt(entry)}
                              aria-label={
                                isPlayingThis
                                  ? 'Stop playing past recording'
                                  : 'Play past recording'
                              }
                              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-surface-container-lowest border-2 border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container hover:text-on-primary-container disabled:opacity-60 cursor-pointer"
                            >
                              {isLoadingThis ? (
                                <Loader2
                                  className={`w-4 h-4 ${reducedMotion ? '' : 'animate-spin'}`}
                                  aria-hidden="true"
                                />
                              ) : isPlayingThis ? (
                                <Square
                                  className="w-4 h-4 fill-current"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Play
                                  className="w-4 h-4 fill-current"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{isPlayingThis ? 'Stop' : 'Play'}</span>
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {isExpanded ? (
                        <div className="px-4 py-4 border-t border-outline-variant bg-surface-container-lowest flex flex-col gap-3.5 text-sm">
                          {isPendingSyncItem ? (
                            <div className="flex flex-col gap-2">
                              <div className="flex flex-wrap items-center gap-4 text-xs font-body text-on-surface-variant">
                                <span>
                                  <strong className="font-headline text-on-surface">
                                    Recorded:{' '}
                                  </strong>
                                  {formatAttemptTimestamp(item.recordedAt)}
                                </span>
                                <span>
                                  <strong className="font-headline text-on-surface">
                                    Duration:{' '}
                                  </strong>
                                  {formatDurationSeconds(item.durationMs)}
                                </span>
                              </div>
                              <p className="font-body text-on-surface">
                                {item.feedback.feedbackMessage}
                              </p>
                              {item.errorMessage ? (
                                <p className="font-body text-xs text-on-surface-variant">
                                  Sync note: {item.errorMessage}
                                </p>
                              ) : null}
                            </div>
                          ) : isLoadingDetail ? (
                            <div className="py-3 flex items-center gap-2 text-xs font-headline font-semibold text-on-surface-variant">
                              <Loader2
                                className={`w-4 h-4 text-primary ${reducedMotion ? '' : 'animate-spin'}`}
                                aria-hidden="true"
                              />
                              <span>Loading score breakdown...</span>
                            </div>
                          ) : (
                            <>
                              {detailError ? (
                                <p className="text-xs font-body text-on-surface-variant">
                                  {detailError}
                                </p>
                              ) : null}

                              <div className="flex flex-col gap-1">
                                {detail.feedback.clarityLabel ? (
                                  <p className="font-headline font-bold text-base text-on-surface">
                                    {detail.feedback.clarityLabel}
                                  </p>
                                ) : null}
                                {detail.feedback.feedbackMessage ? (
                                  <p className="font-body text-on-surface">
                                    {detail.feedback.feedbackMessage}
                                  </p>
                                ) : null}
                                {detail.feedback.encouragementTip ? (
                                  <p className="font-body text-xs md:text-sm text-on-surface-variant">
                                    <span className="font-headline font-bold text-primary">
                                      Tip:{' '}
                                    </span>
                                    {detail.feedback.encouragementTip}
                                  </p>
                                ) : null}
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <div className="rounded-xl bg-surface-container-low p-2.5 border border-outline-variant">
                                  <p className="text-xs font-body text-on-surface-variant">
                                    Overall Accuracy
                                  </p>
                                  <p className="font-headline font-bold text-base text-on-surface tabular-nums">
                                    {formatNumericScore(detail.accuracyScore)}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-surface-container-low p-2.5 border border-outline-variant">
                                  <p className="text-xs font-body text-on-surface-variant">
                                    Pronunciation
                                  </p>
                                  <p className="font-headline font-bold text-base text-on-surface tabular-nums">
                                    {formatNumericScore(detail.pronunciationScore)}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-surface-container-low p-2.5 border border-outline-variant">
                                  <p className="text-xs font-body text-on-surface-variant">
                                    Fluency
                                  </p>
                                  <p className="font-headline font-bold text-base text-on-surface tabular-nums">
                                    {formatNumericScore(detail.fluencyScore)}
                                  </p>
                                </div>
                                <div className="rounded-xl bg-surface-container-low p-2.5 border border-outline-variant">
                                  <p className="text-xs font-body text-on-surface-variant">
                                    Completeness
                                  </p>
                                  <p className="font-headline font-bold text-base text-on-surface tabular-nums">
                                    {formatNumericScore(detail.completenessScore)}
                                  </p>
                                </div>
                              </div>

                              {detail.wordScores.length > 0 ? (
                                <div className="flex flex-col gap-1.5">
                                  <p className="font-headline font-bold text-xs uppercase tracking-wide text-on-surface-variant">
                                    Words
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {detail.wordScores.map((w, idx) => (
                                      <span
                                        key={`hist-word-${w.word}-${idx}`}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border font-headline font-bold text-xs tabular-nums ${getSoftChipClasses(
                                          w.accuracyScore,
                                        )}`}
                                      >
                                        <span>{w.word}</span>
                                        <span>{formatNumericScore(w.accuracyScore)}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ) : null}

                              {detail.phonemeScores.length > 0 ? (
                                <div className="flex flex-col gap-1.5">
                                  <p className="font-headline font-bold text-xs uppercase tracking-wide text-on-surface-variant">
                                    Phonemes
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {detail.phonemeScores.map((ph, idx) => (
                                      <span
                                        key={`hist-ph-${ph.phoneme}-${idx}`}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-mono font-bold text-xs tabular-nums ${getSoftChipClasses(
                                          ph.accuracyScore,
                                        )}`}
                                      >
                                        <span>/{ph.phoneme}/</span>
                                        <span>{formatNumericScore(ph.accuracyScore)}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ) : null}
                            </>
                          )}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
