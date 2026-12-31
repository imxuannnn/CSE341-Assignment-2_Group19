import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CloudOff,
  Home,
  LayoutGrid,
  Lightbulb,
  PartyPopper,
  SquarePlay,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { useAccessibility } from '../../accessibility/AccessibilityProvider.tsx';
import { isYouTubeLink } from '../../lib/pronunciationApi.ts';
import { useOfflineMediaUrl } from '../../lib/pronunciationOffline.ts';
import type { AudioSpeedPref, StudentLessonActivity, StudentProfile } from '../../types.ts';
import { DefaultPracticeSlot, type PracticeSlotRenderer } from './PracticeSlot.tsx';
import { ReferenceVideo, type VideoSource } from './ReferenceVideo.tsx';

interface StudentLessonPlayerProps {
  token: string;
  student: StudentProfile;
  activity: StudentLessonActivity;
  isOffline: boolean;
  onChooseAnother: () => void;
  onEndSession: () => void;
  /** See PracticeSlot.tsx — the Audio Recording & AI Assessment module plugs in here. */
  renderPracticeSlot?: PracticeSlotRenderer;
}

const PLAYBACK_RATE: Record<AudioSpeedPref, number> = {
  'Slow & Clear (0.85x)': 0.85,
  'Normal Pace (1.0x)': 1,
  'Gentle Pitch + Slow': 0.85,
};

const bigNavBtn =
  'inline-flex items-center justify-center gap-2 min-h-[64px] px-6 rounded-full font-headline font-bold text-lg cursor-pointer focus-visible:outline-4 focus-visible:outline-primary disabled:opacity-40 disabled:cursor-not-allowed';

export function StudentLessonPlayer({
  token,
  student,
  activity,
  isOffline,
  onChooseAnother,
  onEndSession,
  renderPracticeSlot = DefaultPracticeSlot,
}: StudentLessonPlayerProps) {
  const { settings: a11y } = useAccessibility();
  const targets = activity.targets ?? [];
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [openVideo, setOpenVideo] = useState<VideoSource | null>(null);
  /** The speech in progress. Events from any older utterance are ignored. */
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const target = targets[Math.min(index, targets.length - 1)];
  const image = useOfflineMediaUrl(target?.articulationImageUrl ?? '');

  const stopSpeech = () => {
    utteranceRef.current = null;
    setPlaying(false);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  // Leaving the lesson: stop the sound.
  useEffect(() => stopSpeech, []);

  // Moving to another word: stop the sound and close the video and guide.
  useEffect(() => {
    stopSpeech();
    setAudioError(false);
    setShowGuide(false);
    setOpenVideo(null);
  }, [index]);

  const play = () => {
    if (!target) return;
    // An embedded video can't be paused from here, so close it instead.
    if (videoRef.current) videoRef.current.pause();
    else setOpenVideo(null);
    setAudioError(false);

    const ttsEnabled = a11y.textToSpeechEnabled;
    if (!ttsEnabled) {
      return;
    }
    if (!('speechSynthesis' in window)) {
      setAudioError(true);
      return;
    }
    stopSpeech();
    const activeSpeed = a11y.audioSpeed ?? student.preferences.audioSpeed;
    const utterance = new SpeechSynthesisUtterance(target.targetText);
    utterance.lang = 'en-US';
    utterance.rate = PLAYBACK_RATE[activeSpeed] ?? 1;
    if (activeSpeed === 'Gentle Pitch + Slow') utterance.pitch = 1.05;
    const finish = (failed: boolean) => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setPlaying(false);
      setAudioError(failed);
    };
    utterance.onend = () => finish(false);
    // Being stopped by something else on the page is not a failure.
    utterance.onerror = (e) => finish(e.error !== 'canceled' && e.error !== 'interrupted');
    utteranceRef.current = utterance;
    setPlaying(true);
    window.speechSynthesis.speak(utterance);
  };

  if (!target) {
    return (
      <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-10 text-center flex flex-col items-center gap-5">
        <p className="font-headline font-bold text-xl">This lesson has no words yet.</p>
        <button type="button" onClick={onChooseAnother} className={`${bigNavBtn} bg-primary text-on-primary`}>
          <LayoutGrid className="w-6 h-6" aria-hidden="true" /> Choose another activity
        </button>
      </div>
    );
  }

  const hasYouTube = isYouTubeLink(target.referenceVideoLink);
  // With only a YouTube link, "Watch on YouTube" is enough; a second button would play the same video.
  const hasMainVideo = Boolean(target.referenceVideoUrl || (target.referenceVideoLink && !hasYouTube));
  const videoButtons: { source: VideoSource; label: string; hideLabel: string; Icon: typeof Video }[] = [
    ...(hasMainVideo
      ? [{ source: 'main' as const, label: 'Watch video', hideLabel: 'Hide video', Icon: Video }]
      : []),
    ...(hasYouTube
      ? [{ source: 'youtube' as const, label: 'Watch on YouTube', hideLabel: 'Hide YouTube', Icon: SquarePlay }]
      : []),
  ];
  const isLast = index === targets.length - 1;

  if (finished) {
    return (
      <section className="bg-success-container text-on-success-container border-2 border-outline-variant rounded-3xl p-10 text-center flex flex-col items-center gap-6 shadow-sm">
        <PartyPopper className="w-16 h-16" aria-hidden="true" />
        <h2 className="font-headline font-bold text-3xl">Well done, {student.name}!</h2>
        <p className="font-body text-xl">You finished &ldquo;{activity.title}&rdquo;.</p>
        <div className="flex flex-wrap justify-center gap-4">
          <button
            type="button"
            onClick={() => {
              setFinished(false);
              setIndex(0);
            }}
            className={`${bigNavBtn} bg-surface-container-lowest text-on-surface border-2 border-outline-variant`}
          >
            Do it again
          </button>
          <button type="button" onClick={onChooseAnother} className={`${bigNavBtn} bg-primary text-on-primary`}>
            <LayoutGrid className="w-6 h-6" aria-hidden="true" /> Choose another activity
          </button>
          <button type="button" onClick={onEndSession} className={`${bigNavBtn} bg-secondary-container text-on-secondary-container`}>
            <Home className="w-6 h-6" aria-hidden="true" /> End session
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={`Lesson: ${activity.title}`} className="flex flex-col gap-6">
      {/* Lesson bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onChooseAnother} className={`${bigNavBtn} min-h-[56px] text-base bg-surface-container-low border-2 border-outline-variant text-on-surface`}>
          <LayoutGrid className="w-5 h-5" aria-hidden="true" /> Choose another activity
        </button>
        <div className="flex items-center gap-3">
          {isOffline ? (
            <span role="status" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-warning-container text-on-warning-container text-sm font-bold">
              <CloudOff className="w-4 h-4" aria-hidden="true" /> Offline
            </span>
          ) : null}
          <button type="button" onClick={onEndSession} className={`${bigNavBtn} min-h-[56px] text-base bg-secondary-container text-on-secondary-container`}>
            <Home className="w-5 h-5" aria-hidden="true" /> End session
          </button>
        </div>
      </div>

      {/* Word card */}
      <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 md:p-10 shadow-sm flex flex-col items-center gap-6 text-center">
        <p className="font-headline font-bold text-base text-on-surface-variant tabular-nums">
          {activity.title} · Word {index + 1} of {targets.length}
        </p>
        <h2 className="font-headline font-extrabold text-6xl md:text-7xl text-on-surface break-words max-w-full">
          {target.targetText}
        </h2>
        {target.phonemes.length > 0 ? (
          <p className="flex flex-wrap justify-center gap-2" aria-label="Sounds">
            {target.phonemes.map((p, i) => (
              <span key={`${p}-${i}`} className="px-4 py-1.5 rounded-full bg-primary-container text-on-primary-container font-mono text-xl">
                /{p}/
              </span>
            ))}
          </p>
        ) : null}

        <button
          type="button"
          onClick={play}
          disabled={!a11y.textToSpeechEnabled}
          aria-label={playing ? `Playing ${target.targetText}. Tap to hear it again` : `Listen to ${target.targetText}`}
          className={`w-40 h-40 md:w-48 md:h-48 rounded-full bg-primary text-on-primary shadow-lg hover:opacity-95 active:scale-95 transition-transform flex flex-col items-center justify-center gap-2 cursor-pointer focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-primary disabled:opacity-50 disabled:cursor-not-allowed ${playing ? 'animate-pulse' : ''}`}
        >
          <Volume2 className="w-16 h-16 md:w-20 md:h-20" aria-hidden="true" />
          <span className="font-headline font-bold text-xl">{playing ? 'Again' : 'Listen'}</span>
        </button>
        {!a11y.textToSpeechEnabled ? (
          <p role="status" className="font-body text-sm text-on-surface-variant">
            Text-to-speech is turned off in Settings. Turn it on to hear the word spoken aloud.
          </p>
        ) : audioError ? (
          <p role="alert" className="font-headline font-semibold text-lg text-error">
            The sound did not play. Tap Listen to try again.
          </p>
        ) : null}

        {videoButtons.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-4">
            {videoButtons.map(({ source, label, hideLabel, Icon }) => {
              const open = openVideo === source;
              return (
                <button
                  key={source}
                  type="button"
                  onClick={() => {
                    stopSpeech();
                    setOpenVideo(open ? null : source);
                  }}
                  aria-expanded={open}
                  aria-controls="reference-video"
                  className={`${bigNavBtn} bg-secondary-container text-on-secondary-container`}
                >
                  {open ? <X className="w-6 h-6" aria-hidden="true" /> : <Icon className="w-6 h-6" aria-hidden="true" />}
                  {open ? hideLabel : label}
                </button>
              );
            })}
          </div>
        ) : null}

        {openVideo ? (
          <div id="reference-video" className="w-full flex flex-col items-center gap-3">
            <ReferenceVideo
              key={openVideo}
              target={target}
              source={openVideo}
              isOffline={isOffline}
              videoRef={videoRef}
              onPlay={stopSpeech}
            />
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setShowGuide((v) => !v)}
          aria-expanded={showGuide}
          aria-controls="articulation-guide"
          className={`${bigNavBtn} bg-tertiary-container text-on-tertiary-container`}
        >
          {showGuide ? <X className="w-6 h-6" aria-hidden="true" /> : <Lightbulb className="w-6 h-6" aria-hidden="true" />}
          {showGuide ? 'Hide help' : 'How do I say it?'}
        </button>

        {showGuide ? (
          <div
            id="articulation-guide"
            className="w-full rounded-3xl border-2 border-outline-variant bg-tertiary-container/40 p-6 flex flex-col md:flex-row items-center gap-6 text-left"
          >
            {target.articulationImageUrl && image.src ? (
              <img
                src={image.src}
                alt={`How your mouth looks when you say ${target.targetText}`}
                className="w-48 h-48 object-contain rounded-2xl bg-surface-container-lowest border border-outline-variant shrink-0"
              />
            ) : null}
            <p className="font-body text-xl leading-relaxed text-on-surface whitespace-pre-line">
              {target.articulationGuidance}
            </p>
          </div>
        ) : null}
      </div>

      {renderPracticeSlot({ token, student, activity, target, isOffline })}

      {/* Previous / next */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          disabled={index === 0}
          className={`${bigNavBtn} bg-surface-container-low border-2 border-outline-variant text-on-surface`}
        >
          <ArrowLeft className="w-6 h-6" aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          onClick={() => (isLast ? setFinished(true) : setIndex((i) => i + 1))}
          className={`${bigNavBtn} bg-primary text-on-primary`}
        >
          {isLast ? 'Finish' : 'Next'} <ArrowRight className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
