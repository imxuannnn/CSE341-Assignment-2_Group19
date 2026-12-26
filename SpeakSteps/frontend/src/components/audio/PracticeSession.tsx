import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Lightbulb,
  Loader2,
  Play,
  Square,
  Star,
  Volume2,
} from 'lucide-react';
import {
  fetchAssessmentHistory,
  fetchRecordingBlobUrl,
  submitAudioAttempt,
} from '../../lib/assessmentApi.ts';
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
  onBack?: () => void;
  onNextWord?: () => void;
  onAttemptCompleted?: (
    student: StudentProfile,
    rewards: StudentRewardsOverviewDto | null,
  ) => void;
}

type SessionStage = 'record' | 'playback' | 'submitting' | 'result';

function createClientAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getSpeechRateFromPref(audioSpeed: StudentProfile['preferences']['audioSpeed']): number {
  if (audioSpeed === 'Normal Pace (1.0x)') return 1.0;
  return 0.85;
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
} {
  if (attempt.attemptStatus === 'Pending Sync') {
    return {
      label: 'Pending Sync',
      className: 'bg-tertiary-container text-on-tertiary-container border-tertiary/40',
    };
  }
  switch (attempt.assessmentStatus) {
    case 'Assessed':
      return {
        label: 'Assessed',
        className: 'bg-success-container text-on-success-container border-success/40',
      };
    case 'Pending Assessment':
      return {
        label: 'Checking',
        className: 'bg-primary-container text-on-primary-container border-primary/40',
      };
    case 'Inconclusive':
      return {
        label: 'Try Again',
        className: 'bg-warning-container text-on-warning-container border-warning/40',
      };
    case 'Failed':
      return {
        label: 'Not Checked',
        className: 'bg-secondary-container text-on-secondary-container border-secondary/40',
      };
    default:
      return {
        label: attempt.assessmentStatus,
        className: 'bg-surface-container-high text-on-surface-variant border-outline-variant',
      };
  }
}

export function PracticeSession({
  token,
  activity,
  student,
  isOffline = false,
  hasNextWord = false,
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

  // Past tries history state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<AssessmentAttemptResponseDto[]>([]);

  // History recording replay state (with strict URL.revokeObjectURL cleanup)
  const [playingAttemptId, setPlayingAttemptId] = useState<string | null>(null);
  const [loadingAudioAttemptId, setLoadingAudioAttemptId] = useState<string | null>(null);
  const historyAudioRef = useRef<HTMLAudioElement | null>(null);
  const historyBlobUrlMapRef = useRef<Map<string, string>>(new Map());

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

  const loadHistory = useCallback(async () => {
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
        err instanceof Error ? err.message : 'Unable to load your past tries right now.',
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [activity.id, isOffline, token]);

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
    void loadHistory();
  }, [
    activity.id,
    loadHistory,
    revokeAllHistoryBlobUrls,
    stopHistoryPlayback,
    stopReferenceAudio,
  ]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      stopReferenceAudio();
      stopHistoryPlayback();
      revokeAllHistoryBlobUrls();
    };
  }, [revokeAllHistoryBlobUrls, stopHistoryPlayback, stopReferenceAudio]);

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

    if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedbackStatus('Pending Sync');
      setLatestAttempt(null);
      setSubmitError(null);
      setStage('result');
      return;
    }

    setStage('submitting');
    setFeedbackStatus('Pending Assessment');
    setSubmitError(null);

    try {
      const formData = new FormData();
      formData.append('audio', recording.blob, `${activity.id}-${activeClientId}.wav`);
      formData.append('activityId', activity.id);
      formData.append('clientAttemptId', activeClientId);
      formData.append('recordedAt', recording.recordedAt);
      formData.append('durationMs', String(recording.durationMs));
      formData.append('locale', 'en-US');

      const response = await submitAudioAttempt(token, formData);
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

      void loadHistory();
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
    clientAttemptId,
    isOffline,
    loadHistory,
    onAttemptCompleted,
    recording,
    stopHistoryPlayback,
    stopReferenceAudio,
    token,
  ]);

  const handleReplayHistoryAttempt = useCallback(
    async (attemptId: string) => {
      if (playingAttemptId === attemptId) {
        stopHistoryPlayback();
        return;
      }

      stopReferenceAudio();
      stopHistoryPlayback();

      try {
        let blobUrl = historyBlobUrlMapRef.current.get(attemptId);
        if (!blobUrl) {
          setLoadingAudioAttemptId(attemptId);
          blobUrl = await fetchRecordingBlobUrl(token, attemptId);
          historyBlobUrlMapRef.current.set(attemptId, blobUrl);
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

      {/* 1. Target Word Card + Listen to Reference */}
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
                <Square className="w-5 h-5 fill-current shrink-0" aria-hidden="true" />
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
              <Lightbulb className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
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
              {historyItems.length}
            </span>
          </span>
          {historyOpen ? (
            <ChevronUp className="w-5 h-5 text-on-surface-variant shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-5 h-5 text-on-surface-variant shrink-0" aria-hidden="true" />
          )}
        </button>

        {historyOpen ? (
          <div className="p-5 border-t border-outline-variant flex flex-col gap-3">
            {historyLoading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-sm font-headline font-semibold text-on-surface-variant">
                <Loader2
                  className={`w-5 h-5 text-primary ${reducedMotion ? '' : 'animate-spin'}`}
                  aria-hidden="true"
                />
                <span>Loading your past tries...</span>
              </div>
            ) : historyError ? (
              <p className="py-4 text-center font-body text-sm text-on-surface-variant">
                {historyError}
              </p>
            ) : historyItems.length === 0 ? (
              <p className="py-6 text-center font-body text-base text-on-surface-variant">
                No past tries for &ldquo;{activity.word}&rdquo; yet. Tap the microphone above to
                record your first try!
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {historyItems.map((item) => {
                  const statusBadge = getHistoryStatusBadge(item);
                  const isPlayingThis = playingAttemptId === item.attemptId;
                  const isLoadingThis = loadingAudioAttemptId === item.attemptId;
                  const hasRecording = Boolean(item.audioUrl);

                  return (
                    <li
                      key={item.attemptId}
                      className="rounded-2xl border border-outline-variant bg-surface-container-low px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center px-3 py-0.5 rounded-full border text-xs font-headline font-bold ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>

                          {item.assessmentStatus === 'Assessed' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-headline font-bold text-warning">
                              <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                              <span className="tabular-nums">
                                {item.feedback.starsEarned}{' '}
                                {item.feedback.starsEarned === 1 ? 'star' : 'stars'}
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
                        </p>
                      </div>

                      {hasRecording ? (
                        <button
                          type="button"
                          disabled={isLoadingThis}
                          onClick={() => void handleReplayHistoryAttempt(item.attemptId)}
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
                            <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                          ) : (
                            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                          )}
                          <span>{isPlayingThis ? 'Stop' : 'Play'}</span>
                        </button>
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
