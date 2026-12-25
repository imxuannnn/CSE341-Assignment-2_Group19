import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';

export interface RecordingPlaybackProps {
  audioBlob: Blob;
  durationMs: number;
  onDiscard: () => void;
  onSubmit: () => void;
  isSubmitting?: boolean;
  disabled?: boolean;
  targetWord?: string;
}

function formatPlaybackClock(ms: number): string {
  const clampedSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(clampedSeconds / 60);
  const seconds = clampedSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function RecordingPlayback({
  audioBlob,
  durationMs,
  onDiscard,
  onSubmit,
  isSubmitting = false,
  disabled = false,
  targetWord,
}: RecordingPlaybackProps) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [metadataDurationMs, setMetadataDurationMs] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(audioBlob);
    setAudioUrl(objectUrl);
    setIsPlaying(false);
    setCurrentTimeMs(0);
    setMetadataDurationMs(null);

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      URL.revokeObjectURL(objectUrl);
    };
  }, [audioBlob]);

  const effectiveDurationMs = Math.max(
    1,
    metadataDurationMs && Number.isFinite(metadataDurationMs) && metadataDurationMs > 0
      ? metadataDurationMs
      : durationMs,
  );

  const clampedCurrentMs = Math.min(effectiveDurationMs, Math.max(0, currentTimeMs));
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round((clampedCurrentMs / effectiveDurationMs) * 100)),
  );

  const pauseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setIsPlaying(false);
  }, []);

  const handleTogglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl || disabled || isSubmitting) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    if (audio.ended || audio.currentTime * 1000 >= effectiveDurationMs - 40) {
      audio.currentTime = 0;
      setCurrentTimeMs(0);
    }

    try {
      await audio.play();
    } catch {
      setIsPlaying(false);
    }
  }, [audioUrl, disabled, effectiveDurationMs, isSubmitting]);

  const handleListenAgain = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl || disabled || isSubmitting) return;

    audio.pause();
    audio.currentTime = 0;
    setCurrentTimeMs(0);

    try {
      await audio.play();
    } catch {
      setIsPlaying(false);
    }
  }, [audioUrl, disabled, isSubmitting]);

  const handleDiscardClick = useCallback(() => {
    if (isSubmitting || disabled) return;
    pauseAudio();
    onDiscard();
  }, [disabled, isSubmitting, onDiscard, pauseAudio]);

  const handleSubmitClick = useCallback(() => {
    if (isSubmitting || disabled) return;
    pauseAudio();
    onSubmit();
  }, [disabled, isSubmitting, onSubmit, pauseAudio]);

  return (
    <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-5 w-full">
      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const sec = e.currentTarget.duration;
          if (Number.isFinite(sec) && sec > 0) {
            setMetadataDurationMs(Math.round(sec * 1000));
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTimeMs(Math.round(e.currentTarget.currentTime * 1000));
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTimeMs(effectiveDurationMs);
        }}
      />

      {/* Friendly heading */}
      <div className="flex flex-col gap-1 text-center">
        <h3 className="font-headline font-bold text-lg md:text-xl text-on-surface">
          {targetWord
            ? `Great job recording "${targetWord}"!`
            : 'Great job! Listen to your voice'}
        </h3>
        <p className="font-body text-sm text-on-surface-variant">
          {isSubmitting
            ? 'Hang tight while we listen to your pronunciation...'
            : 'You can listen to your recording, record again, or check your voice!'}
        </p>
      </div>

      {/* Play / Pause Toggle + Visual Progress Bar + Time Display */}
      <div className="bg-surface-container-low border-2 border-outline-variant rounded-2xl p-4 flex items-center gap-4">
        <button
          type="button"
          onClick={() => void handleTogglePlayPause()}
          disabled={!audioUrl || disabled || isSubmitting}
          aria-label={isPlaying ? 'Pause your recording' : 'Play your recording'}
          className="inline-flex items-center justify-center w-14 h-14 min-h-[56px] min-w-[56px] rounded-full bg-primary text-on-primary border-2 border-on-primary-container shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
        >
          {isPlaying ? (
            <Pause className="w-6 h-6 fill-current" aria-hidden="true" />
          ) : (
            <Play className="w-6 h-6 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>

        <div className="flex-1 flex flex-col gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-headline font-bold text-on-surface">
              <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <span>{isPlaying ? 'Playing your voice...' : 'Your recording'}</span>
            </span>
            <span className="font-mono font-bold text-on-surface tabular-nums">
              {formatPlaybackClock(clampedCurrentMs)} /{' '}
              {formatPlaybackClock(effectiveDurationMs)}
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Recording playback progress"
            aria-valuemin={0}
            aria-valuemax={effectiveDurationMs}
            aria-valuenow={clampedCurrentMs}
            className="w-full h-3.5 rounded-full bg-surface-container-highest overflow-hidden border border-outline-variant"
          >
            <div
              className="h-full bg-primary rounded-full transition-all duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Tablet-Friendly Action Row (>= 56px touch targets) */}
      <div
        className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full"
        aria-live="polite"
      >
        <button
          type="button"
          onClick={() => void handleListenAgain()}
          disabled={!audioUrl || disabled || isSubmitting}
          aria-label="Listen again from the beginning"
          className="inline-flex items-center justify-center gap-2.5 min-h-[56px] px-5 py-3 rounded-2xl bg-tertiary-container text-on-tertiary-container border-2 border-tertiary font-headline font-bold text-base hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-tertiary/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <Volume2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Listen Again</span>
        </button>

        <button
          type="button"
          onClick={handleDiscardClick}
          disabled={isSubmitting || disabled}
          aria-label="Discard recording and record again"
          className="inline-flex items-center justify-center gap-2.5 min-h-[56px] px-5 py-3 rounded-2xl bg-surface-container-low text-on-surface border-2 border-outline-variant font-headline font-bold text-base hover:bg-secondary-container hover:text-on-secondary-container focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Record Again</span>
        </button>

        <button
          type="button"
          onClick={handleSubmitClick}
          disabled={isSubmitting || disabled}
          aria-busy={isSubmitting}
          aria-label={
            isSubmitting
              ? 'Checking your voice, please wait'
              : 'Submit recording to check my voice'
          }
          className="inline-flex items-center justify-center gap-2.5 min-h-[56px] px-5 py-3 rounded-2xl bg-success text-on-success border-2 border-on-success-container font-headline font-bold text-base shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-success/40 disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-5 h-5 shrink-0 animate-spin" aria-hidden="true" />
              <span>Checking...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Check My Voice</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
