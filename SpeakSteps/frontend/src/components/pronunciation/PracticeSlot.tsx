import type { ReactNode } from 'react';
import { Mic } from 'lucide-react';
import type { PronunciationTarget, StudentLessonActivity, StudentProfile } from '../../types.ts';

/**
 * ── Integration point for the Audio Recording & AI Assessment module ──
 *
 * StudentLessonPlayer renders a "practice slot" under every target word. This module ships only
 * the placeholder below. The assessment module should provide its own renderer and pass it to the
 * player:
 *
 *   <StudentLessonPlayer renderPracticeSlot={(props) => <RecordAndAssess {...props} />} ... />
 *
 * Everything the recorder needs is in PracticeSlotProps: the target (text, phonemes, reference
 * audio URL for comparison), the lesson, the student (preferences), the session token and whether
 * the device is offline (so attempts can be queued, see lib/offlineSync.ts).
 * Call `onAttemptComplete` after an attempt so the player can react (e.g. enable "Next").
 */
export interface PracticeSlotProps {
  token: string;
  student: StudentProfile;
  activity: StudentLessonActivity;
  target: PronunciationTarget;
  isOffline: boolean;
  onAttemptComplete?: (result: { targetId: string; starsEarned?: number }) => void;
}

export type PracticeSlotRenderer = (props: PracticeSlotProps) => ReactNode;

/** Placeholder until recording & assessment is built: a gentle prompt to say the word aloud. */
export const DefaultPracticeSlot: PracticeSlotRenderer = ({ target }) => (
  <div
    data-practice-slot="placeholder"
    className="rounded-3xl border-2 border-dashed border-outline-variant bg-surface-container-low p-5 flex items-center gap-4"
  >
    <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-secondary-container text-secondary shrink-0">
      <Mic className="w-7 h-7" aria-hidden="true" />
    </span>
    <p className="font-headline font-bold text-lg text-on-surface">
      Now you try! Say &ldquo;{target.targetText}&rdquo; out loud.
    </p>
  </div>
);
