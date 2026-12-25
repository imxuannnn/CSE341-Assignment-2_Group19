import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatDateTime,
  formatDurationSeconds,
  type ActivityProgressItemDto,
  type PracticeAttemptDto,
} from '../../lib/progressApi.ts';
import { AssessmentStatusBadge } from './AssessmentDetailModal.tsx';
import { ActivityStatusBadge } from './ProgressDetailHeader.tsx';

interface InlineAudioPlayerProps {
  audioUrl: string;
  token: string;
}

function InlineAudioPlayer({ audioUrl, token }: InlineAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setError(null);

    let revokedUrl: string | null = null;
    let cancelled = false;

    if (audioUrl.startsWith('/api/')) {
      setLoading(true);
      fetch(audioUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Unable to load audio (${res.status}).`);
          }
          const blob = await res.blob();
          if (cancelled) return;
          revokedUrl = URL.createObjectURL(blob);
          setResolvedSrc(revokedUrl);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Unable to load audio.');
            setResolvedSrc(null);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setResolvedSrc(audioUrl);
      setLoading(false);
    }

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [audioUrl, token]);

  const handlePlay = async () => {
    if (!audioRef.current) return;
    try {
      await audioRef.current.play();
      setIsPlaying(true);
    } catch {
      setError('Playback could not be started.');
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

  if (loading) {
    return (
      <p className="font-body text-xs text-on-surface-variant">
        Loading audio recording...
      </p>
    );
  }

  if (error) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-error">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </div>
    );
  }

  if (!resolvedSrc) return null;

  const pct = duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  return (
    <div className="rounded-xl bg-surface-container-lowest p-3 flex flex-wrap items-center gap-2.5">
      <audio
        ref={audioRef}
        src={resolvedSrc}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onError={() => setError('Audio recording could not be played.')}
      />

      {!isPlaying ? (
        <button
          type="button"
          onClick={handlePlay}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Play</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handlePause}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full bg-secondary text-on-secondary font-headline font-bold text-xs cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Pause</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleReplay}
        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-xs hover:bg-primary-container cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Replay</span>
      </button>

      <div className="flex-1 min-w-[120px] flex items-center gap-2">
        <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
        <div className="flex-1 h-2 rounded-full bg-surface-container-highest overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="font-mono text-[11px] text-on-surface-variant tabular-nums">
          {Math.floor(currentTime)}s{duration > 0 ? ` / ${Math.ceil(duration)}s` : ''}
        </span>
      </div>
    </div>
  );
}

interface ActivityAttemptsModalProps {
  activity: ActivityProgressItemDto | null;
  attempts: PracticeAttemptDto[];
  studentName: string;
  token: string;
  onClose: () => void;
}

export function ActivityAttemptsModal({
  activity,
  attempts,
  studentName,
  token,
  onClose,
}: ActivityAttemptsModalProps) {
  useEffect(() => {
    if (!activity) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activity, onClose]);

  if (!activity) return null;

  const displayWord =
    activity.targetWords && activity.targetWords.length > 0
      ? activity.targetWords.join(', ')
      : activity.title;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-attempts-heading"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-surface-container-lowest rounded-3xl shadow-xl p-6 md:p-8 flex flex-col gap-6">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 pb-4 border-b border-outline-variant/60">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="activity-attempts-heading"
                className="font-headline font-bold text-2xl text-on-surface"
              >
                {displayWord}
              </h2>
              <ActivityStatusBadge status={activity.status} />
            </div>
            <p className="font-body text-xs text-on-surface-variant">
              {studentName} · {activity.category}
              {activity.difficultyLevel ? ` · ${activity.difficultyLevel}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close activity details"
            className="w-10 h-10 rounded-full bg-surface-container-low hover:bg-primary-container text-on-surface inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Quick Summary Strip */}
        <section className="grid grid-cols-3 gap-3 bg-surface-container-low rounded-2xl p-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">Attempts</span>
            <strong className="font-headline font-bold text-xl text-on-surface tabular-nums">
              {attempts.length}
            </strong>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Highest Accuracy
            </span>
            <strong className="font-headline font-bold text-xl text-primary tabular-nums">
              {activity.highestAccuracy !== null ? `${activity.highestAccuracy}%` : 'Unavailable'}
            </strong>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Latest Accuracy
            </span>
            <strong className="font-headline font-bold text-xl text-on-surface tabular-nums">
              {activity.latestAccuracy !== null ? `${activity.latestAccuracy}%` : 'Unavailable'}
            </strong>
          </div>
        </section>

        {/* Individual Attempts List */}
        <section className="flex flex-col gap-3">
          <h3 className="font-headline font-bold text-base text-on-surface">
            Practice Attempts ({attempts.length})
          </h3>

          {attempts.length === 0 ? (
            <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center flex flex-col items-center gap-2">
              <VolumeX className="w-6 h-6 text-on-surface-variant" aria-hidden="true" />
              <p className="font-body text-sm text-on-surface-variant">
                No practice attempts recorded for this word in the selected reporting period.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {attempts.map((att, idx) => {
                const hasValidScore =
                  att.assessmentStatus === 'Assessed' && att.accuracyScore !== null;

                return (
                  <article
                    key={att.id}
                    className="rounded-2xl bg-surface-container-low/75 p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                        <span className="font-headline font-bold text-sm text-on-surface">
                          Attempt #{attempts.length - idx}
                        </span>
                        <span>·</span>
                        <span>{formatDateTime(att.attemptedAt)}</span>
                        <span>·</span>
                        <span className="font-semibold text-on-surface">{att.attemptStatus}</span>
                        {att.durationSeconds !== null ? (
                          <>
                            <span>·</span>
                            <span className="font-mono">
                              {formatDurationSeconds(att.durationSeconds)}
                            </span>
                          </>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <AssessmentStatusBadge status={att.assessmentStatus} />
                        {hasValidScore ? (
                          <span className="font-headline font-extrabold text-lg text-primary tabular-nums">
                            {att.accuracyScore}%
                          </span>
                        ) : (
                          <span className="font-body text-xs text-on-surface-variant italic">
                            Unavailable
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Word & Phoneme Scores (only if actually stored) */}
                    {(att.wordLevelAccuracy && att.wordLevelAccuracy.length > 0) ||
                    (att.phonemeLevelAccuracy && att.phonemeLevelAccuracy.length > 0) ? (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {att.wordLevelAccuracy?.map((w, wIdx) => (
                          <span key={`w-${wIdx}`} className="font-semibold text-on-surface">
                            Word {w.word}:{' '}
                            <span className="text-primary">
                              {w.accuracy !== null ? `${w.accuracy}%` : '—'}
                            </span>
                          </span>
                        ))}
                        {att.phonemeLevelAccuracy?.map((ph, pIdx) => (
                          <span key={`p-${pIdx}`} className="font-mono text-on-surface">
                            {ph.phoneme}{' '}
                            <strong className="text-primary">
                              {ph.accuracy !== null ? `${ph.accuracy}%` : '—'}
                            </strong>
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {/* Authorised Audio Playback */}
                    {att.audioUrl ? (
                      <InlineAudioPlayer audioUrl={att.audioUrl} token={token} />
                    ) : null}

                    {/* Feedback & Guidance */}
                    {att.feedback ? (
                      <p className="font-body text-xs text-on-surface">{att.feedback}</p>
                    ) : null}

                    {att.encouragementTip ? (
                      <p className="font-body text-xs text-on-surface-variant">
                        <strong className="text-on-surface">Tip:</strong> {att.encouragementTip}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant pt-1">
                      <span className="inline-flex items-center gap-1">
                        {att.aiProvider ? (
                          <>
                            <Sparkles className="w-3 h-3 text-primary" aria-hidden="true" />
                            <span>{att.aiProvider}</span>
                          </>
                        ) : (
                          <span>No AI assessment provider</span>
                        )}
                      </span>
                      {att.starsEarned > 0 ? (
                        <span className="inline-flex items-center gap-1 font-headline font-bold text-warning">
                          <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                          <span>+{att.starsEarned} Stars</span>
                        </span>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <footer className="flex justify-end pt-2 border-t border-outline-variant/60">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
