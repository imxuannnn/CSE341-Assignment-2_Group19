import { BookOpen, ChevronRight, CloudOff, Loader2 } from 'lucide-react';
import { ACTIVITY_TYPE_LABELS } from '../../lib/pronunciationApi.ts';
import type { StudentLessonActivity } from '../../types.ts';

interface StudentLessonBrowserProps {
  lessons: StudentLessonActivity[];
  loading: boolean;
  isOffline: boolean;
  onOpen: (lesson: StudentLessonActivity) => void;
}

const CARD_COLOURS = [
  'bg-primary-container text-on-primary-container',
  'bg-secondary-container text-on-secondary-container',
  'bg-tertiary-container text-on-tertiary-container',
  'bg-success-container text-on-success-container',
];

/** Child-friendly list of assigned lessons: big cards, short text, one tap to open. */
export function StudentLessonBrowser({ lessons, loading, isOffline, onOpen }: StudentLessonBrowserProps) {
  if (loading && lessons.length === 0) {
    return (
      <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 flex items-center justify-center gap-3 font-headline font-semibold text-lg">
        <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> Getting your lessons…
      </div>
    );
  }

  if (lessons.length === 0) {
    return (
      <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-10 text-center flex flex-col items-center gap-3 shadow-sm">
        <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
          {isOffline ? <CloudOff className="w-7 h-7" aria-hidden="true" /> : <BookOpen className="w-7 h-7" aria-hidden="true" />}
        </span>
        <p className="font-headline font-semibold text-lg text-on-surface">
          {isOffline ? 'No saved lessons yet. Connect to the internet to get them.' : 'No lessons yet'}
        </p>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-5">
      {lessons.map((lesson, i) => (
        <li key={lesson.id}>
          <button
            type="button"
            onClick={() => onOpen(lesson)}
            className={`w-full min-h-[112px] rounded-3xl border-2 border-outline-variant p-6 shadow-sm hover:shadow-md transition-shadow flex items-center gap-4 text-left cursor-pointer focus-visible:outline-4 focus-visible:outline-primary ${CARD_COLOURS[i % CARD_COLOURS.length]}`}
          >
            <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-primary shrink-0">
              <BookOpen className="w-8 h-8" aria-hidden="true" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-headline font-bold text-2xl truncate">{lesson.title}</span>
              <span className="block font-body text-base tabular-nums">
                {lesson.targetCount} {lesson.targetCount === 1 ? 'word' : 'words'} ·{' '}
                {ACTIVITY_TYPE_LABELS[lesson.activityType]}
              </span>
            </span>
            <ChevronRight className="w-8 h-8 shrink-0" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
