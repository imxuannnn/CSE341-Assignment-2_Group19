import { useState, type RefObject } from 'react';
import { videoLinkPlayer } from '../../lib/pronunciationApi.ts';
import { useOfflineMediaUrl } from '../../lib/pronunciationOffline.ts';
import type { PronunciationTarget } from '../../types.ts';

interface ReferenceVideoProps {
  target: PronunciationTarget;
  isOffline: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlay: () => void;
}

const frameClass =
  'w-full max-w-2xl rounded-3xl border-2 border-outline-variant bg-surface-container-low';

/** The uploaded video if there is one; the teacher's link when there isn't, or when it won't play. */
export function ReferenceVideo({ target, isOffline, videoRef, onPlay }: ReferenceVideoProps) {
  const upload = useOfflineMediaUrl(target.referenceVideoUrl ?? '');
  const [uploadFailed, setUploadFailed] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const label = `Video showing how to say ${target.targetText}`;
  const message = (text: string) => (
    <p role="alert" className="font-headline font-semibold text-lg text-error">
      {text}
    </p>
  );
  const player = (src: string, onError: () => void) => (
    <video
      key={src}
      ref={videoRef}
      src={src}
      controls
      playsInline
      preload="auto"
      aria-label={label}
      onPlay={onPlay}
      onError={onError}
      className={`${frameClass} max-h-[60vh]`}
    />
  );

  if (target.referenceVideoUrl && !uploadFailed) {
    return upload.ready ? player(upload.src, () => setUploadFailed(true)) : null;
  }

  const link = target.referenceVideoLink ? videoLinkPlayer(target.referenceVideoLink) : null;
  if (link && isOffline) return message('This video needs the internet. Connect and try again.');
  if (link?.kind === 'embed') {
    return (
      <iframe
        src={link.src}
        title={label}
        // No popups or top-level navigation: the child stays in SpeakSteps.
        sandbox="allow-scripts allow-same-origin allow-presentation"
        // YouTube refuses to play embeds that send no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        className={`${frameClass} aspect-video`}
      />
    );
  }
  if (link && !linkFailed) return player(link.src, () => setLinkFailed(true));

  return message(
    isOffline && !upload.src.startsWith('blob:')
      ? 'This video is not saved yet. Connect to the internet and try again.'
      : 'The video did not play. Close it and try again.',
  );
}
