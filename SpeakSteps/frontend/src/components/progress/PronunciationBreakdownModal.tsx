import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  formatDateTime,
  formatDurationSeconds,
  type PhonemePerformanceDto,
  type PracticeAttemptDto,
  type TargetWordPerformanceDto,
} from '../../lib/progressApi.ts';
import { AssessmentStatusBadge } from './AssessmentDetailModal.tsx';
import { ImprovementBadge } from './ProgressDetailHeader.tsx';

function MiniAudioPlayer({ audioUrl, token }: { audioUrl: string; token: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setError(null);

    let revoked: string | null = null;
    let cancelled = false;

    if (audioUrl.startsWith('/api/')) {
      setLoading(true);
      fetch(audioUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
        .then(async (res) => {
          if (!res.ok) throw new Error(`Unable to load audio (${res.status}).`);
          const blob = await res.blob();
          if (cancelled) return;
          revoked = URL.createObjectURL(blob);
          setSrc(revoked);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Unable to load audio.');
            setSrc(null);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setSrc(audioUrl);
      setLoading(false);
    }

    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [audioUrl, token]);

  const handlePlay = async () => {
    if (!audioRef.current) return;
    try {
      await audioRef.current.play();
      setPlaying(true);
    } catch {
      setError('Playback could not be started.');
      setPlaying(false);
    }
  };

  const handlePause = () => {
    if (!audioRef.current) return;
    audioRef.current.pause();
    setPlaying(false);
  };

  const handleReplay = async () => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = 0;
    setCurrentTime(0);
    await handlePlay();
  };

  if (loading) {
    return <p className="font-body text-xs text-on-surface-variant">Loading audio...</p>;
  }
  if (error) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-error">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </div>
    );
  }
  if (!src) return null;

  const pct = duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  return (
    <div className="rounded-xl bg-surface-container-lowest p-2.5 flex flex-wrap items-center gap-2.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onError={() => setError('Audio recording could not be played.')}
      />

      {!playing ? (
        <button
          type="button"
          onClick={handlePlay}
          className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Play</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handlePause}
          className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-secondary text-on-secondary font-headline font-bold text-xs cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Pause</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleReplay}
        className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-xs hover:bg-primary-container cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Replay</span>
      </button>

      <div className="flex-1 min-w-[110px] flex items-center gap-2">
        <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
        <div className="flex-1 h-2 rounded-full bg-surface-container-highest overflow-hidden">
          <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
        <span className="font-mono text-[11px] text-on-surface-variant tabular-nums">
          {Math.floor(currentTime)}s{duration > 0 ? ` / ${Math.ceil(duration)}s` : ''}
        </span>
      </div>
    </div>
  );
}

export type BreakdownSelection =
  | { kind: 'phoneme'; item: PhonemePerformanceDto }
  | { kind: 'word'; item: TargetWordPerformanceDto };

interface PronunciationBreakdownModalProps {
  selection: BreakdownSelection | null;
  allAssessments: PracticeAttemptDto[];
  token: string;
  onClose: () => void;
}

export function PronunciationBreakdownModal({
  selection,
  allAssessments,
  token,
  onClose,
}: PronunciationBreakdownModalProps) {
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, onClose]);

  if (!selection) return null;

  const matchingAttempts =
    selection.kind === 'phoneme'
      ? allAssessments.filter(
          (att) =>
            att.assessmentStatus === 'Assessed' &&
            att.phonemeLevelAccuracy?.some(
              (ph) => ph.phoneme.trim() === selection.item.phoneme.trim(),
            ),
        )
      : allAssessments.filter(
          (att) =>
            att.targetWord.trim().toLowerCase() ===
            selection.item.targetWord.trim().toLowerCase(),
        );

  const heading =
    selection.kind === 'phoneme'
      ? `Phoneme ${selection.item.phoneme}`
      : selection.item.targetWord;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="breakdown-modal-heading"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-surface-container-lowest rounded-3xl shadow-xl p-6 md:p-8 flex flex-col gap-5">
        <header className="flex items-start justify-between gap-4 pb-4 border-b border-outline-variant/60">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="breakdown-modal-heading"
                className="font-headline font-bold text-2xl text-on-surface"
              >
                {heading}
              </h2>
              <ImprovementBadge label={selection.item.indicator} />
            </div>

            {selection.kind === 'phoneme' ? (
              <p className="font-body text-xs text-on-surface-variant">
                Related words:{' '}
                <strong className="font-headline text-on-surface">
                  {selection.item.words.length > 0
                    ? selection.item.words.join(', ')
                    : 'None'}
                </strong>
              </p>
            ) : selection.item.targetPhonemes.length > 0 ? (
              <p className="font-mono text-xs text-primary">
                Phonemes: {selection.item.targetPhonemes.join(' ')}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close breakdown details"
            className="w-10 h-10 rounded-full bg-surface-container-low hover:bg-primary-container text-on-surface inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Summary Metrics */}
        <section className="grid grid-cols-3 gap-3 bg-surface-container-low rounded-2xl p-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              {selection.kind === 'phoneme' ? 'Assessments' : 'Attempts'}
            </span>
            <strong className="font-headline font-bold text-xl text-on-surface tabular-nums">
              {selection.kind === 'phoneme'
                ? selection.item.totalAssessments
                : selection.item.totalAttempts}
            </strong>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Average Accuracy
            </span>
            <strong className="font-headline font-bold text-xl text-primary tabular-nums">
              {selection.item.averageAccuracy !== null
                ? `${selection.item.averageAccuracy}%`
                : 'Unavailable'}
            </strong>
          </div>
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Latest Accuracy
            </span>
            <strong className="font-headline font-bold text-xl text-on-surface tabular-nums">
              {selection.item.latestAccuracy !== null
                ? `${selection.item.latestAccuracy}%`
                : 'Unavailable'}
            </strong>
          </div>
        </section>

        {/* Matching Attempts */}
        <section className="flex flex-col gap-3">
          <h3 className="font-headline font-bold text-base text-on-surface">
            Assessment History ({matchingAttempts.length})
          </h3>

          {matchingAttempts.length === 0 ? (
            <div className="py-6 px-4 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
              No detailed attempts available for this selection.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {matchingAttempts.map((att) => {
                const phonemeEntry =
                  selection.kind === 'phoneme'
                    ? att.phonemeLevelAccuracy?.find(
                        (p) => p.phoneme.trim() === selection.item.phoneme.trim(),
                      )
                    : null;

                const displayScore =
                  selection.kind === 'phoneme'
                    ? phonemeEntry?.accuracy ?? null
                    : att.assessmentStatus === 'Assessed'
                      ? att.accuracyScore
                      : null;

                return (
                  <article
                    key={att.id}
                    className="rounded-2xl bg-surface-container-low/75 p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                        <span className="font-headline font-bold text-sm text-on-surface">
                          {att.targetWord}
                        </span>
                        <span>·</span>
                        <span>{formatDateTime(att.attemptedAt)}</span>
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
                        {displayScore !== null ? (
                          <span className="font-headline font-extrabold text-lg text-primary tabular-nums">
                            {displayScore}%
                          </span>
                        ) : (
                          <span className="font-body text-xs text-on-surface-variant italic">
                            Unavailable
                          </span>
                        )}
                      </div>
                    </div>

                    {selection.kind === 'word' &&
                    att.phonemeLevelAccuracy &&
                    att.phonemeLevelAccuracy.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {att.phonemeLevelAccuracy.map((ph, idx) => (
                          <span key={`${ph.phoneme}-${idx}`} className="font-mono text-on-surface">
                            {ph.phoneme}{' '}
                            <strong className="text-primary">
                              {ph.accuracy !== null ? `${ph.accuracy}%` : '—'}
                            </strong>
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {att.audioUrl ? (
                      <MiniAudioPlayer audioUrl={att.audioUrl} token={token} />
                    ) : null}

                    {att.feedback ? (
                      <p className="font-body text-xs text-on-surface">{att.feedback}</p>
                    ) : null}

                    {att.aiProvider ? (
                      <div className="flex items-center gap-1 text-[11px] text-on-surface-variant">
                        <Sparkles className="w-3 h-3 text-primary" aria-hidden="true" />
                        <span>{att.aiProvider}</span>
                      </div>
                    ) : null}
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
