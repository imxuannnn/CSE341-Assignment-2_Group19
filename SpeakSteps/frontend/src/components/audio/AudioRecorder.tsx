import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Mic, RotateCcw, Square, Volume2 } from 'lucide-react';
import {
  startMicrophoneWavCapture,
  validateAudioBlob,
  type WavCaptureSession,
} from '../../lib/audioWavEncoder.ts';

export interface RecordedAudioPayload {
  blob: Blob;
  durationMs: number;
  peakAmplitude: number;
  rmsAmplitude: number;
  recordedAt: string;
}

export type AudioRecorderState =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'processing'
  | 'error';

export interface AudioRecorderProps {
  onRecordingComplete: (payload: RecordedAudioPayload) => void;
  disabled?: boolean;
  maxDurationMs?: number;
  targetWord?: string;
  reducedMotion?: boolean;
}

const DEFAULT_MAX_DURATION_MS = 15_000;
const METER_BAR_THRESHOLDS = [
  0.06, 0.14, 0.22, 0.3, 0.38, 0.46, 0.55, 0.64, 0.73, 0.82, 0.9, 0.97,
];

function formatDurationClock(ms: number): string {
  const clampedSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(clampedSeconds / 60);
  const seconds = clampedSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function getFriendlyMicrophoneError(err: unknown): {
  message: string;
  isValidationRetry: boolean;
} {
  const name =
    err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
      ? err.name
      : '';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return {
      message:
        'The microphone is turned off right now. Please ask your teacher or grown-up to allow the microphone, then tap Try Again!',
      isValidationRetry: false,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      message:
        'We could not find a microphone on this tablet or computer. Please ask your teacher or grown-up to check the microphone!',
      isValidationRetry: false,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      message:
        'Another app is using the microphone right now. Please ask a grown-up to check, then tap Try Again!',
      isValidationRetry: false,
    };
  }

  return {
    message:
      'Something went wrong starting the microphone. Let’s take a breath and tap Try Again!',
    isValidationRetry: false,
  };
}

export function AudioRecorder({
  onRecordingComplete,
  disabled = false,
  maxDurationMs = DEFAULT_MAX_DURATION_MS,
  targetWord,
  reducedMotion = false,
}: AudioRecorderProps) {
  const safeMaxDurationMs = Math.max(1000, Math.min(20_000, maxDurationMs));

  const [recorderState, setRecorderState] = useState<AudioRecorderState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidationPrompt, setIsValidationPrompt] = useState(false);

  const isMountedRef = useRef(true);
  const isStoppingRef = useRef(false);
  const sessionRef = useRef<WavCaptureSession | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const autoStopIdRef = useRef<number | null>(null);
  const recordingStartTimeRef = useRef<number>(0);

  const clearTimersAndAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
    if (autoStopIdRef.current !== null) {
      window.clearTimeout(autoStopIdRef.current);
      autoStopIdRef.current = null;
    }
  }, []);

  const stopTracksIfAny = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
  }, []);

  const cancelActiveSession = useCallback(async () => {
    clearTimersAndAnimation();
    const activeSession = sessionRef.current;
    sessionRef.current = null;
    if (activeSession) {
      await activeSession.cancel().catch(() => {});
    }
    stopTracksIfAny();
  }, [clearTimersAndAnimation, stopTracksIfAny]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      void cancelActiveSession();
    };
  }, [cancelActiveSession]);

  const stopRecording = useCallback(async () => {
    if (isStoppingRef.current) return;
    const activeSession = sessionRef.current;
    if (!activeSession) return;

    isStoppingRef.current = true;
    sessionRef.current = null;
    clearTimersAndAnimation();

    if (isMountedRef.current) {
      setRecorderState('processing');
      setVolumeLevel(0);
    }

    try {
      const recordedAt = new Date().toISOString();
      const encoded = await activeSession.stopAndEncode();
      stopTracksIfAny();

      if (!isMountedRef.current) return;

      const validation = validateAudioBlob(
        encoded.blob,
        encoded.durationMs,
        encoded.peakAmplitude,
        encoded.rmsAmplitude,
      );

      if (!validation.valid) {
        setIsValidationPrompt(true);
        setErrorMessage(
          validation.childMessage ??
            'Let’s try saying the word one more time nice and clear!',
        );
        setRecorderState('error');
        setElapsedMs(0);
        return;
      }

      setErrorMessage(null);
      setIsValidationPrompt(false);
      setRecorderState('idle');
      setElapsedMs(0);

      onRecordingComplete({
        blob: encoded.blob,
        durationMs: encoded.durationMs,
        peakAmplitude: encoded.peakAmplitude,
        rmsAmplitude: encoded.rmsAmplitude,
        recordedAt,
      });
    } catch {
      stopTracksIfAny();
      if (!isMountedRef.current) return;
      setIsValidationPrompt(true);
      setErrorMessage(
        'We could not save that voice recording cleanly. Tap Try Again to speak once more!',
      );
      setRecorderState('error');
      setElapsedMs(0);
    } finally {
      isStoppingRef.current = false;
    }
  }, [clearTimersAndAnimation, onRecordingComplete, stopTracksIfAny]);

  const startRecording = useCallback(async () => {
    if (
      disabled ||
      recorderState === 'requesting' ||
      recorderState === 'recording' ||
      recorderState === 'processing'
    ) {
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setIsValidationPrompt(false);
      setErrorMessage(
        'This browser cannot record voice yet. Please open SpeakSteps in Chrome, Edge, or Safari.',
      );
      setRecorderState('error');
      return;
    }

    await cancelActiveSession();

    setErrorMessage(null);
    setIsValidationPrompt(false);
    setElapsedMs(0);
    setVolumeLevel(0);
    setRecorderState('requesting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const session = await startMicrophoneWavCapture(stream);

      if (!isMountedRef.current) {
        await session.cancel();
        return;
      }

      sessionRef.current = session;
      isStoppingRef.current = false;
      recordingStartTimeRef.current = performance.now();
      setRecorderState('recording');

      const updateMeterLoop = () => {
        if (!isMountedRef.current || !sessionRef.current) return;
        const { normalizedLevel } = sessionRef.current.getVolumeReading();
        setVolumeLevel((prev) =>
          reducedMotion ? normalizedLevel : prev * 0.35 + normalizedLevel * 0.65,
        );
        rafIdRef.current = window.requestAnimationFrame(updateMeterLoop);
      };
      rafIdRef.current = window.requestAnimationFrame(updateMeterLoop);

      timerIdRef.current = window.setInterval(() => {
        if (!isMountedRef.current || !sessionRef.current) return;
        const nowElapsed = Math.min(
          safeMaxDurationMs,
          Math.round(performance.now() - recordingStartTimeRef.current),
        );
        setElapsedMs(nowElapsed);
        if (nowElapsed >= safeMaxDurationMs) {
          void stopRecording();
        }
      }, 100);

      autoStopIdRef.current = window.setTimeout(() => {
        void stopRecording();
      }, safeMaxDurationMs);
    } catch (err) {
      stopTracksIfAny();
      if (!isMountedRef.current) return;
      const friendly = getFriendlyMicrophoneError(err);
      setIsValidationPrompt(friendly.isValidationRetry);
      setErrorMessage(friendly.message);
      setRecorderState('error');
    }
  }, [
    cancelActiveSession,
    disabled,
    recorderState,
    reducedMotion,
    safeMaxDurationMs,
    stopRecording,
    stopTracksIfAny,
  ]);

  const progressPct = Math.min(
    100,
    Math.max(0, Math.round((elapsedMs / safeMaxDurationMs) * 100)),
  );
  const volumePct = Math.round(volumeLevel * 100);

  const liveAnnouncement =
    recorderState === 'requesting'
      ? 'Getting microphone ready...'
      : recorderState === 'recording'
        ? targetWord
          ? `Recording now. Say ${targetWord} clearly.`
          : 'Recording now. Speak clearly into the microphone.'
        : recorderState === 'processing'
          ? 'Getting your recording ready...'
          : recorderState === 'error' && errorMessage
            ? errorMessage
            : targetWord
              ? `Ready to record ${targetWord}.`
              : 'Ready to record your voice.';

  return (
    <div
      data-mic-active={recorderState === 'requesting' || recorderState === 'recording'}
      className={`bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col items-center gap-5 w-full ${
        reducedMotion ? 'reduced-motion-mode' : ''
      }`}
    >
      {/* Screen-reader polite status region */}
      <div className="sr-only" aria-live="polite" role="status">
        {liveAnnouncement}
      </div>

      {/* Header prompt */}
      <div className="text-center flex flex-col gap-1">
        <p className="font-headline font-bold text-lg md:text-xl text-on-surface">
          {recorderState === 'recording'
            ? targetWord
              ? `Say "${targetWord}" out loud!`
              : 'Speak clearly now!'
            : recorderState === 'requesting'
              ? 'Turning on your microphone...'
              : recorderState === 'processing'
                ? 'Saving your voice...'
                : targetWord
                  ? `Tap the microphone and say "${targetWord}"`
                  : 'Tap the microphone when you are ready to speak'}
        </p>
        <p className="font-body text-sm text-on-surface-variant">
          {recorderState === 'recording'
            ? 'Tap Stop as soon as you finish saying the word.'
            : `Up to ${Math.round(safeMaxDurationMs / 1000)} seconds — take a calm breath first.`}
        </p>
      </div>

      {/* Gentle error / validation retry banner */}
      {recorderState === 'error' && errorMessage ? (
        <div
          role="alert"
          className={`w-full rounded-2xl border-2 px-5 py-4 flex items-start gap-3 ${
            isValidationPrompt
              ? 'bg-warning-container border-warning text-on-warning-container'
              : 'bg-error-container border-error text-on-error-container'
          }`}
        >
          <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex flex-col gap-1 text-left">
            <p className="font-headline font-bold text-base">
              {isValidationPrompt ? 'Let’s give it another try!' : 'Microphone Needs Help'}
            </p>
            <p className="font-body text-sm md:text-base leading-relaxed">
              {errorMessage}
            </p>
          </div>
        </div>
      ) : null}

      {/* Live visual volume meter & elapsed timer while recording */}
      {recorderState === 'recording' ? (
        <div className="w-full max-w-md flex flex-col gap-3 bg-surface-container-low border-2 border-outline-variant rounded-2xl p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 font-headline font-bold text-sm text-on-surface">
              <span
                className={`inline-block w-3 h-3 rounded-full bg-error ${
                  reducedMotion ? '' : 'animate-pulse'
                }`}
                aria-hidden="true"
              />
              <span>Listening...</span>
            </span>

            <span
              className="font-mono font-bold text-base text-on-surface tabular-nums"
              aria-label={`Elapsed time ${formatDurationClock(elapsedMs)} of ${formatDurationClock(safeMaxDurationMs)}`}
            >
              {formatDurationClock(elapsedMs)} / {formatDurationClock(safeMaxDurationMs)}
            </span>
          </div>

          {/* 12-bar accessible live volume meter */}
          <div
            role="meter"
            aria-label="Microphone volume level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={volumePct}
            className="flex items-end justify-between gap-1.5 h-12 px-2 py-1 rounded-xl bg-surface-container-lowest border border-outline-variant"
          >
            <Volume2
              className="w-5 h-5 text-primary shrink-0 self-center mr-1"
              aria-hidden="true"
            />
            {METER_BAR_THRESHOLDS.map((threshold, idx) => {
              const active = volumeLevel >= threshold;
              const heightPct = 30 + Math.round(((idx + 1) / METER_BAR_THRESHOLDS.length) * 70);
              const activeColor =
                idx >= 9
                  ? 'bg-warning'
                  : idx >= 3
                    ? 'bg-success'
                    : 'bg-primary';

              return (
                <span
                  key={threshold}
                  style={{ height: `${heightPct}%` }}
                  className={`flex-1 rounded-full ${
                    reducedMotion ? '' : 'transition-colors duration-75'
                  } ${active ? activeColor : 'bg-surface-container-highest'}`}
                />
              );
            })}
          </div>

          {/* Elapsed duration bar */}
          <div
            className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden"
            aria-hidden="true"
          >
            <div
              className={`h-full bg-primary rounded-full ${
                reducedMotion ? '' : 'transition-all duration-100'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Main Tablet-Friendly Action Button (>= 64px height, high-contrast border-2) */}
      <div className="flex flex-wrap items-center justify-center gap-4 w-full">
        {recorderState === 'recording' ? (
          <button
            type="button"
            onClick={() => void stopRecording()}
            aria-label={
              targetWord
                ? `Stop recording pronunciation for ${targetWord}`
                : 'Stop recording'
            }
            className="inline-flex items-center justify-center gap-3 min-h-[68px] min-w-[240px] px-8 py-4 rounded-full bg-error text-on-error border-2 border-on-surface/20 font-headline font-bold text-lg shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-error/40 cursor-pointer"
          >
            <Square className="w-6 h-6 fill-current shrink-0" aria-hidden="true" />
            <span>Stop Recording</span>
          </button>
        ) : recorderState === 'requesting' || recorderState === 'processing' ? (
          <button
            type="button"
            disabled
            aria-busy="true"
            aria-label={
              recorderState === 'requesting'
                ? 'Requesting microphone permission'
                : 'Processing voice recording'
            }
            className="inline-flex items-center justify-center gap-3 min-h-[68px] min-w-[240px] px-8 py-4 rounded-full bg-surface-container-high text-on-surface border-2 border-outline-variant font-headline font-bold text-lg opacity-85 cursor-not-allowed"
          >
            <Loader2
              className={`w-6 h-6 text-primary shrink-0 ${
                reducedMotion ? '' : 'animate-spin'
              }`}
              aria-hidden="true"
            />
            <span>
              {recorderState === 'requesting' ? 'Starting Mic...' : 'Getting Ready...'}
            </span>
          </button>
        ) : recorderState === 'error' ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void startRecording()}
            aria-label={
              targetWord
                ? `Try recording ${targetWord} again`
                : 'Try recording your voice again'
            }
            className="inline-flex items-center justify-center gap-3 min-h-[68px] min-w-[240px] px-8 py-4 rounded-full bg-primary text-on-primary border-2 border-on-primary-container font-headline font-bold text-lg shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <RotateCcw className="w-6 h-6 shrink-0" aria-hidden="true" />
            <span>Try Again</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void startRecording()}
            aria-label={
              targetWord
                ? `Start recording pronunciation for ${targetWord}`
                : 'Start recording your voice'
            }
            className="inline-flex items-center justify-center gap-3 min-h-[68px] min-w-[240px] px-8 py-4 rounded-full bg-primary text-on-primary border-2 border-on-primary-container font-headline font-bold text-lg shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Mic className="w-7 h-7 shrink-0" aria-hidden="true" />
            <span>Tap to Speak</span>
          </button>
        )}
      </div>
    </div>
  );
}
