import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CloudOff,
  Loader2,
  Mic,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
} from 'lucide-react';
import type {
  AssessmentAttemptResponseDto,
  PhonemeScoreDto,
  StudentFeedbackDto,
  WordScoreDto,
} from '../../types.ts';

export type FeedbackDisplayStatus =
  | 'Pending Sync'
  | 'Pending Assessment'
  | 'Assessed'
  | 'Inconclusive'
  | 'Failed';

export interface AssessmentFeedbackProps {
  status: FeedbackDisplayStatus;
  attempt?: AssessmentAttemptResponseDto | null;
  feedback?: StudentFeedbackDto | null;
  errorMessage?: string | null;
  reducedMotion?: boolean;
  onTryAgain: () => void;
  onRetrySubmit?: () => void;
  onNextWord?: () => void;
  hasNextWord?: boolean;
}

function getSoftChipClasses(score: number | null): string {
  if (score === null) {
    return 'bg-tertiary-container text-on-tertiary-container border-tertiary/40';
  }
  if (score >= 80) {
    return 'bg-success-container text-on-success-container border-success/50';
  }
  if (score >= 60) {
    return 'bg-warning-container text-on-warning-container border-warning/50';
  }
  return 'bg-tertiary-container text-on-tertiary-container border-tertiary/50';
}

function getSoftScoreLabel(score: number | null): string {
  if (score === null) return 'Practising';
  if (score >= 80) return 'Clear';
  if (score >= 60) return 'Almost';
  return 'Keep going';
}

function formatNumericScore(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return '—';
  }
  return `${Math.round(score)}%`;
}

export function AssessmentFeedback({
  status,
  attempt,
  feedback,
  errorMessage,
  reducedMotion = false,
  onTryAgain,
  onRetrySubmit,
  onNextWord,
  hasNextWord = false,
}: AssessmentFeedbackProps) {
  const [showTeacherDetail, setShowTeacherDetail] = useState(false);

  const resolvedFeedback = feedback ?? attempt?.feedback ?? null;
  const wordScores: WordScoreDto[] = attempt?.wordScores ?? [];
  const phonemeScores: PhonemeScoreDto[] = attempt?.phonemeScores ?? [];
  const starsEarned = Math.max(0, Math.min(3, resolvedFeedback?.starsEarned ?? 0));

  return (
    <section
      aria-live="polite"
      className={`bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-5 w-full ${
        reducedMotion ? 'reduced-motion-mode' : ''
      }`}
    >
      {/* 1. Pending Sync */}
      {status === 'Pending Sync' ? (
        <div className="rounded-2xl bg-tertiary-container border-2 border-tertiary/40 p-6 flex flex-col items-center text-center gap-3">
          <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-tertiary">
            <CloudOff className="w-8 h-8" aria-hidden="true" />
          </span>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface-container-lowest text-tertiary font-headline font-bold text-xs uppercase tracking-wide border border-tertiary/30">
            Pending Sync
          </span>
          <h3 className="font-headline font-bold text-xl md:text-2xl text-on-tertiary-container">
            Saved on this tablet!
          </h3>
          <p className="font-body text-base text-on-tertiary-container max-w-lg leading-relaxed">
            Saved on this tablet! We will check it as soon as the internet is back.
          </p>
        </div>
      ) : null}

      {/* 2. Pending Assessment */}
      {status === 'Pending Assessment' ? (
        <div className="rounded-2xl bg-primary-container border-2 border-primary/30 p-8 flex flex-col items-center text-center gap-4">
          <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-primary">
            <Loader2
              className={`w-8 h-8 ${reducedMotion ? '' : 'animate-spin'}`}
              aria-hidden="true"
            />
          </span>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface-container-lowest text-primary font-headline font-bold text-xs uppercase tracking-wide border border-primary/30">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pending Assessment</span>
          </span>
          <h3 className="font-headline font-bold text-xl md:text-2xl text-on-primary-container">
            Listening closely to your voice...
          </h3>
          <p className="font-body text-base text-on-primary-container max-w-md">
            Just a moment while we check how clearly you said the word!
          </p>
        </div>
      ) : null}

      {/* 3. Assessed */}
      {status === 'Assessed' ? (
        <div className="flex flex-col gap-5">
          {/* Stars & Child-Friendly Praise */}
          <div className="rounded-2xl bg-success-container border-2 border-success/40 p-6 flex flex-col items-center text-center gap-3">
            <div
              className="flex items-center justify-center gap-3"
              aria-label={`You earned ${starsEarned} out of 3 stars`}
            >
              {[1, 2, 3].map((index) => {
                const earned = index <= starsEarned;
                return (
                  <span
                    key={index}
                    className={`inline-flex items-center justify-center w-14 h-14 rounded-full border-2 ${
                      earned
                        ? 'bg-warning-container border-warning text-warning shadow-sm'
                        : 'bg-surface-container-lowest border-outline-variant text-outline-variant'
                    }`}
                  >
                    <Star
                      className={`w-8 h-8 ${earned ? 'fill-current' : ''}`}
                      aria-hidden="true"
                    />
                  </span>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface-container-lowest text-success font-headline font-bold text-xs uppercase tracking-wide border border-success/30">
              +{starsEarned} {starsEarned === 1 ? 'Star' : 'Stars'} Earned
            </span>

            <h3 className="font-headline font-bold text-2xl text-on-success-container">
              {resolvedFeedback?.clarityLabel || 'Wonderful Speaking!'}
            </h3>

            <p className="font-body text-base md:text-lg text-on-success-container max-w-xl leading-relaxed">
              {resolvedFeedback?.feedbackMessage ||
                'Awesome job practising your English pronunciation!'}
            </p>

            {resolvedFeedback?.encouragementTip ? (
              <div className="mt-1 rounded-2xl bg-surface-container-lowest/90 border border-success/30 px-4 py-3 text-sm md:text-base font-body text-on-surface max-w-xl">
                <span className="font-headline font-bold text-primary">Tip: </span>
                {resolvedFeedback.encouragementTip}
              </div>
            ) : null}
          </div>

          {/* Simple Color-Coded Word & Phoneme Chips (soft green / amber / blue — never harsh red) */}
          {(wordScores.length > 0 || phonemeScores.length > 0) ? (
            <div className="bg-surface-container-low border-2 border-outline-variant rounded-2xl p-5 flex flex-col gap-4">
              {wordScores.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="font-headline font-bold text-sm text-on-surface-variant uppercase tracking-wide">
                    Words You Said
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {wordScores.map((w, idx) => (
                      <span
                        key={`${w.word}-${idx}`}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl border-2 font-headline font-bold text-base ${getSoftChipClasses(
                          w.accuracyScore,
                        )}`}
                      >
                        <span>{w.word}</span>
                        <span className="text-xs font-body font-semibold opacity-85">
                          · {getSoftScoreLabel(w.accuracyScore)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {phonemeScores.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="font-headline font-bold text-sm text-on-surface-variant uppercase tracking-wide">
                    Sounds Breakdown
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {phonemeScores.map((ph, idx) => (
                      <span
                        key={`${ph.phoneme}-${idx}`}
                        className={`inline-flex items-center px-3.5 py-1.5 rounded-full border-2 font-mono font-bold text-sm ${getSoftChipClasses(
                          ph.accuracyScore,
                        )}`}
                      >
                        /{ph.phoneme}/
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Collapsible Teacher Detail Toggle */}
          {attempt ? (
            <div className="border-2 border-outline-variant rounded-2xl overflow-hidden bg-surface-container-lowest">
              <button
                type="button"
                onClick={() => setShowTeacherDetail((prev) => !prev)}
                aria-expanded={showTeacherDetail}
                className="w-full min-h-[48px] px-5 py-3 flex items-center justify-between gap-3 bg-surface-container-low hover:bg-surface-container font-headline font-bold text-sm text-on-surface cursor-pointer"
              >
                <span>Teacher Detail (Numeric Scores)</span>
                {showTeacherDetail ? (
                  <ChevronUp className="w-5 h-5 text-on-surface-variant" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-on-surface-variant" aria-hidden="true" />
                )}
              </button>

              {showTeacherDetail ? (
                <div className="p-5 flex flex-col gap-4 border-t border-outline-variant text-sm">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant">
                      <p className="text-xs font-body text-on-surface-variant">Overall Accuracy</p>
                      <p className="font-headline font-bold text-lg text-on-surface tabular-nums">
                        {formatNumericScore(attempt.accuracyScore)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant">
                      <p className="text-xs font-body text-on-surface-variant">Pronunciation</p>
                      <p className="font-headline font-bold text-lg text-on-surface tabular-nums">
                        {formatNumericScore(attempt.pronunciationScore)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant">
                      <p className="text-xs font-body text-on-surface-variant">Fluency</p>
                      <p className="font-headline font-bold text-lg text-on-surface tabular-nums">
                        {formatNumericScore(attempt.fluencyScore)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant">
                      <p className="text-xs font-body text-on-surface-variant">Completeness</p>
                      <p className="font-headline font-bold text-lg text-on-surface tabular-nums">
                        {formatNumericScore(attempt.completenessScore)}
                      </p>
                    </div>
                  </div>

                  {attempt.spokenText ? (
                    <p className="font-body text-on-surface-variant">
                      <span className="font-headline font-bold text-on-surface">
                        Recognized speech:{' '}
                      </span>
                      &ldquo;{attempt.spokenText}&rdquo;
                    </p>
                  ) : null}

                  {wordScores.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="font-headline font-bold text-xs uppercase text-on-surface-variant">
                        Word Accuracy
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {wordScores.map((w, idx) => (
                          <span
                            key={`detail-word-${w.word}-${idx}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface-container-low border border-outline-variant font-mono text-xs text-on-surface tabular-nums"
                          >
                            <span>{w.word}</span>
                            <span className="font-bold">{formatNumericScore(w.accuracyScore)}</span>
                            {w.errorType && w.errorType !== 'None' ? (
                              <span className="text-on-surface-variant">({w.errorType})</span>
                            ) : null}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {phonemeScores.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="font-headline font-bold text-xs uppercase text-on-surface-variant">
                        Phoneme Accuracy
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {phonemeScores.map((ph, idx) => (
                          <span
                            key={`detail-ph-${ph.phoneme}-${idx}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant font-mono text-xs text-on-surface tabular-nums"
                          >
                            <span>/{ph.phoneme}/</span>
                            <span className="font-bold">
                              {formatNumericScore(ph.accuracyScore)}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <p className="text-xs font-body text-on-surface-variant">
                    Provider: {attempt.aiProvider ?? 'Unknown'}
                    {attempt.providerVersion ? ` (${attempt.providerVersion})` : ''} · Status:{' '}
                    {attempt.assessmentStatus}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 4. Inconclusive */}
      {status === 'Inconclusive' ? (
        <div className="rounded-2xl bg-warning-container border-2 border-warning/50 p-6 flex flex-col items-center text-center gap-3">
          <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-warning">
            <Mic className="w-8 h-8" aria-hidden="true" />
          </span>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface-container-lowest text-warning font-headline font-bold text-xs uppercase tracking-wide border border-warning/30">
            Inconclusive
          </span>
          <h3 className="font-headline font-bold text-xl md:text-2xl text-on-warning-container">
            Oops, it was a bit quiet! Let&apos;s try again.
          </h3>
          <p className="font-body text-base text-on-warning-container max-w-lg leading-relaxed">
            {resolvedFeedback?.feedbackMessage ||
              "We couldn't hear that clearly — move a little closer to the microphone and try one more time!"}
          </p>
          {resolvedFeedback?.encouragementTip ? (
            <p className="font-body text-sm text-on-warning-container/90 max-w-lg">
              {resolvedFeedback.encouragementTip}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* 5. Failed */}
      {status === 'Failed' ? (
        <div className="rounded-2xl bg-secondary-container border-2 border-secondary/40 p-6 flex flex-col items-center text-center gap-3">
          <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-surface-container-lowest text-secondary">
            <AlertCircle className="w-8 h-8" aria-hidden="true" />
          </span>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-surface-container-lowest text-secondary font-headline font-bold text-xs uppercase tracking-wide border border-secondary/30">
            Could Not Check Yet
          </span>
          <h3 className="font-headline font-bold text-xl md:text-2xl text-on-secondary-container">
            Oops! Something got in the way.
          </h3>
          <p className="font-body text-base text-on-secondary-container max-w-lg leading-relaxed">
            {errorMessage ||
              resolvedFeedback?.feedbackMessage ||
              "We couldn't check your recording right now, and that's okay! Tap retry to check it again."}
          </p>

          {onRetrySubmit ? (
            <button
              type="button"
              onClick={onRetrySubmit}
              className="mt-2 inline-flex items-center justify-center gap-2.5 min-h-[56px] px-7 py-3 rounded-2xl bg-primary text-on-primary border-2 border-on-primary-container font-headline font-bold text-base shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 cursor-pointer"
            >
              <RefreshCw className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Retry Checking My Voice</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Large Tablet-Friendly Footer Action Buttons (>= 56px touch targets) */}
      {status !== 'Pending Assessment' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full pt-1">
          <button
            type="button"
            onClick={onTryAgain}
            className="inline-flex items-center justify-center gap-2.5 min-h-[56px] px-6 py-3 rounded-2xl bg-primary-container text-on-primary-container border-2 border-primary font-headline font-bold text-base hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 cursor-pointer"
          >
            <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Try Again</span>
          </button>

          {onNextWord ? (
            <button
              type="button"
              onClick={onNextWord}
              className="inline-flex items-center justify-center gap-2.5 min-h-[56px] px-6 py-3 rounded-2xl bg-primary text-on-primary border-2 border-on-primary-container font-headline font-bold text-base shadow-sm hover:opacity-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 cursor-pointer"
            >
              <span>{hasNextWord ? 'Next Word' : 'Back to Word List'}</span>
              <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
