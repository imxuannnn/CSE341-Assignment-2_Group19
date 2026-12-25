import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatDateTime,
  formatDurationSeconds,
  type AssessmentStatus,
  type PracticeAttemptDto,
} from '../../lib/progressApi.ts';

interface AssessmentDetailModalProps {
  attempt: PracticeAttemptDto | null;
  token: string;
  onClose: () => void;
}

export function AssessmentStatusBadge({ status }: { status: AssessmentStatus }) {
  if (status === 'Assessed') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-container text-on-success-container font-headline font-bold text-xs whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Assessed</span>
      </span>
    );
  }
  if (status === 'Pending Assessment') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-container text-on-tertiary-container font-headline font-bold text-xs whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Pending Assessment</span>
      </span>
    );
  }
  if (status === 'Inconclusive') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-warning-container text-on-warning-container font-headline font-bold text-xs whitespace-nowrap">
        <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Inconclusive</span>
      </span>
    );
  }
  if (status === 'Failed') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-error-container text-on-error-container font-headline font-bold text-xs whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant font-headline font-bold text-xs whitespace-nowrap">
      <span>Not Assessed</span>
    </span>
  );
}

export function AssessmentDetailModal({
  attempt,
  token,
  onClose,
}: AssessmentDetailModalProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [resolvedAudioSrc, setResolvedAudioSrc] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  useEffect(() => {
    if (!attempt) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [attempt, onClose]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioDuration(0);
    setAudioError(null);

    if (!attempt?.audioUrl) {
      setResolvedAudioSrc(null);
      setAudioLoading(false);
      return;
    }

    const rawUrl = attempt.audioUrl;
    let revokedBlobUrl: string | null = null;
    let cancelled = false;

    // Fetch protected /api/* audio streams with Bearer auth token so authorized recordings work cleanly
    if (rawUrl.startsWith('/api/')) {
      setAudioLoading(true);
      fetch(rawUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Unable to load audio recording (${res.status}).`);
          }
          const blob = await res.blob();
          if (cancelled) return;
          revokedBlobUrl = URL.createObjectURL(blob);
          setResolvedAudioSrc(revokedBlobUrl);
        })
        .catch((err) => {
          if (!cancelled) {
            setAudioError(
              err instanceof Error ? err.message : 'Unable to load student audio recording.',
            );
            setResolvedAudioSrc(null);
          }
        })
        .finally(() => {
          if (!cancelled) setAudioLoading(false);
        });
    } else {
      setResolvedAudioSrc(rawUrl);
      setAudioLoading(false);
    }

    return () => {
      cancelled = true;
      if (revokedBlobUrl) {
        URL.revokeObjectURL(revokedBlobUrl);
      }
    };
  }, [attempt, token]);

  if (!attempt) return null;

  const handlePlay = async () => {
    if (!audioRef.current) return;
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch {
      setAudioError('Playback could not be started for this recording.');
      setIsPlaying(false);
    }
  };

  const handlePause = () => {
    if (!audioRef.current) return;
    audioRef.current.pause();
    setIsPlaying(false);
  };

  const handleReplay = async () => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = 0;
    setCurrentTime(0);
    await handlePlay();
  };

  const hasValidScore =
    attempt.assessmentStatus === 'Assessed' &&
    typeof attempt.accuracyScore === 'number';

  const progressPct =
    audioDuration > 0 ? Math.min(100, Math.round((currentTime / audioDuration) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-detail-heading"
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-surface-container-lowest border border-outline-variant rounded-3xl shadow-xl p-6 md:p-8 flex flex-col gap-6">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
          <div className="flex flex-col gap-1">
            <p className="font-body text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Practice Attempt &amp; Assessment Details
            </p>
            <h2
              id="assessment-detail-heading"
              className="font-headline font-bold text-2xl text-on-surface"
            >
              &ldquo;{attempt.targetWord}&rdquo;
            </h2>
            {attempt.targetPhonemes.length > 0 ? (
              <p className="font-mono text-xs text-primary">
                Phonemes: {attempt.targetPhonemes.join(' ')}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close assessment details"
            className="w-10 h-10 rounded-full bg-surface-container-low hover:bg-primary-container text-on-surface inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* 7.1 Recording Information */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-surface-container-low rounded-2xl p-4 border border-outline-variant">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">Student</span>
            <span className="font-headline font-bold text-sm text-on-surface">
              {attempt.studentName}
            </span>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Related Activity
            </span>
            <span className="font-headline font-bold text-sm text-on-surface">
              {attempt.activityName}
            </span>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Recording Date &amp; Time
            </span>
            <span className="font-body text-sm text-on-surface">
              {formatDateTime(attempt.attemptedAt)}
            </span>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Attempt &amp; Assessment Status
            </span>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="px-2.5 py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant text-xs font-semibold text-on-surface">
                {attempt.attemptStatus}
              </span>
              <AssessmentStatusBadge status={attempt.assessmentStatus} />
            </div>
          </div>
          {attempt.durationSeconds !== null ? (
            <div>
              <span className="font-body text-xs text-on-surface-variant block">
                Recording Duration
              </span>
              <span className="font-mono text-sm text-on-surface">
                {formatDurationSeconds(attempt.durationSeconds)}
              </span>
            </div>
          ) : null}
          {attempt.aiProvider ? (
            <div>
              <span className="font-body text-xs text-on-surface-variant block">
                AI Assessment Provider
              </span>
              <span className="inline-flex items-center gap-1 font-headline font-semibold text-sm text-primary">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{attempt.aiProvider}</span>
              </span>
            </div>
          ) : null}
        </section>

        {/* 7.2 Pronunciation Assessment Scores */}
        <section className="flex flex-col gap-4">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            Pronunciation Assessment
          </h3>

          {/* Overall Accuracy */}
          <div className="rounded-2xl border border-outline-variant p-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-headline font-bold text-sm text-on-surface">
                Overall Pronunciation Accuracy
              </p>
              <p className="font-body text-xs text-on-surface-variant">
                {hasValidScore
                  ? 'Verified AI pronunciation assessment score'
                  : 'Only displayed when a valid AI assessment score is recorded'}
              </p>
            </div>
            {hasValidScore ? (
              <span className="font-headline font-extrabold text-2xl text-primary tabular-nums">
                {attempt.accuracyScore}%
              </span>
            ) : (
              <span className="font-body text-sm text-on-surface-variant italic">
                Not available
              </span>
            )}
          </div>

          {/* Word-Level Accuracy (only if genuinely recorded) */}
          {attempt.wordLevelAccuracy && attempt.wordLevelAccuracy.length > 0 ? (
            <div className="rounded-2xl border border-outline-variant p-4 flex flex-col gap-3">
              <p className="font-headline font-bold text-sm text-on-surface">
                Word-Level Accuracy
              </p>
              <div className="flex flex-col gap-2">
                {attempt.wordLevelAccuracy.map((w, idx) => (
                  <div
                    key={`${w.word}-${idx}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="font-headline font-semibold text-on-surface">
                      {w.word}
                      {w.status ? (
                        <span className="ml-2 text-xs text-on-surface-variant">
                          ({w.status})
                        </span>
                      ) : null}
                    </span>
                    <span className="font-mono font-semibold text-primary tabular-nums">
                      {w.accuracy !== null ? `${w.accuracy}%` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Phoneme-Level Accuracy (only if genuinely recorded — never invented) */}
          {attempt.phonemeLevelAccuracy && attempt.phonemeLevelAccuracy.length > 0 ? (
            <div className="rounded-2xl border border-outline-variant p-4 flex flex-col gap-3">
              <p className="font-headline font-bold text-sm text-on-surface">
                Phoneme-Level Accuracy
              </p>
              <div className="flex flex-wrap gap-2">
                {attempt.phonemeLevelAccuracy.map((ph, idx) => (
                  <div
                    key={`${ph.phoneme}-${idx}`}
                    className="px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant flex items-center gap-2"
                  >
                    <span className="font-mono font-bold text-sm text-on-surface">
                      {ph.phoneme}
                    </span>
                    <span className="font-headline font-bold text-xs text-primary tabular-nums">
                      {ph.accuracy !== null ? `${ph.accuracy}%` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* 7.3 Audio Playback (Strictly hidden when no recording is available) */}
        <section className="flex flex-col gap-3">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            Student Recording Playback
          </h3>

          {attempt.audioUrl ? (
            <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-4 flex flex-col gap-3">
              {audioLoading ? (
                <p className="font-body text-sm text-on-surface-variant">
                  Loading authorised audio recording...
                </p>
              ) : audioError ? (
                <div className="flex items-center gap-2 text-sm text-error">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{audioError}</span>
                </div>
              ) : resolvedAudioSrc ? (
                <>
                  <audio
                    ref={audioRef}
                    src={resolvedAudioSrc}
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur)) setAudioDuration(dur);
                    }}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onEnded={() => setIsPlaying(false)}
                    onPause={() => setIsPlaying(false)}
                    onPlay={() => setIsPlaying(true)}
                    onError={() =>
                      setAudioError('This audio recording could not be played.')
                    }
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    {!isPlaying ? (
                      <button
                        type="button"
                        onClick={handlePlay}
                        className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                      >
                        <Play className="w-4 h-4" aria-hidden="true" />
                        <span>Play</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handlePause}
                        className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-full bg-secondary text-on-secondary font-headline font-bold text-sm cursor-pointer"
                      >
                        <Pause className="w-4 h-4" aria-hidden="true" />
                        <span>Pause</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleReplay}
                      className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full bg-surface-container-lowest border border-outline-variant text-on-surface font-headline font-bold text-sm hover:bg-primary-container cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      <span>Replay</span>
                    </button>

                    <div className="flex-1 min-w-[140px] flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                      <div className="flex-1 h-2.5 rounded-full bg-surface-container-highest overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                        {Math.floor(currentTime)}s
                        {audioDuration > 0 ? ` / ${Math.ceil(audioDuration)}s` : ''}
                      </span>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-container-low p-4 flex items-center gap-3 text-sm text-on-surface-variant">
              <VolumeX className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>No audio recording is stored for this practice attempt.</span>
            </div>
          )}
        </section>

        {/* 7.4 Assessment Feedback */}
        <section className="flex flex-col gap-3">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            Assessment Feedback
          </h3>

          {attempt.assessmentStatus === 'Assessed' ? (
            <div className="rounded-2xl bg-success-container/60 border border-outline-variant p-4 flex flex-col gap-1.5">
              <p className="font-headline font-bold text-sm text-on-success-container">
                Assessment Completed
              </p>
              <p className="font-body text-sm text-on-surface">
                {attempt.feedback || 'Pronunciation assessment completed with valid scores.'}
              </p>
            </div>
          ) : null}

          {attempt.assessmentStatus === 'Inconclusive' ? (
            <div className="rounded-2xl bg-warning-container/70 border border-outline-variant p-4 flex flex-col gap-1.5">
              <p className="font-headline font-bold text-sm text-on-warning-container">
                Inconclusive Assessment Result
              </p>
              <p className="font-body text-sm text-on-surface">
                {attempt.feedback ||
                  'The recording was processed, but a usable pronunciation accuracy score could not be determined (excluded from accuracy averages).'}
              </p>
            </div>
          ) : null}

          {attempt.assessmentStatus === 'Pending Assessment' ? (
            <div className="rounded-2xl bg-tertiary-container/60 border border-outline-variant p-4 flex flex-col gap-1.5">
              <p className="font-headline font-bold text-sm text-on-tertiary-container">
                Pending AI Pronunciation Assessment
              </p>
              <p className="font-body text-sm text-on-surface">
                {attempt.feedback ||
                  'This attempt has been submitted and is currently waiting for AI assessment processing.'}
              </p>
            </div>
          ) : null}

          {attempt.assessmentStatus === 'Failed' ? (
            <div className="rounded-2xl bg-error-container/60 border border-outline-variant p-4 flex flex-col gap-1.5">
              <p className="font-headline font-bold text-sm text-on-error-container">
                Assessment Processing Failed
              </p>
              <p className="font-body text-sm text-on-surface">
                {attempt.feedback ||
                  'An error occurred while evaluating this pronunciation attempt. It is excluded from accuracy calculations.'}
              </p>
            </div>
          ) : null}

          {attempt.assessmentStatus === 'Not Assessed' ? (
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-1.5">
              <p className="font-headline font-bold text-sm text-on-surface">
                Practice Record (No AI Speech Assessment)
              </p>
              <p className="font-body text-sm text-on-surface-variant">
                {attempt.feedback ||
                  'No AI pronunciation assessment was recorded for this practice entry.'}
              </p>
            </div>
          ) : null}

          {attempt.encouragementTip ? (
            <div className="rounded-2xl bg-primary-container/50 border border-outline-variant p-4">
              <p className="font-headline font-bold text-xs uppercase tracking-wide text-on-primary-container">
                Articulation Guidance Note
              </p>
              <p className="font-body text-sm text-on-surface mt-1">
                {attempt.encouragementTip}
              </p>
            </div>
          ) : null}
        </section>

        <footer className="flex justify-end pt-2 border-t border-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
          >
            Close Details
          </button>
        </footer>
      </div>
    </div>
  );
}
