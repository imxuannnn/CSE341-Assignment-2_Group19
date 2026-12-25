import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Sparkles, Volume2 } from 'lucide-react';
import {
  fetchStudentAssessments,
  formatDateTime,
  formatDurationSeconds,
  type DateRangeQuery,
  type PracticeAttemptDto,
  type StudentAnalyticsResponseDto,
  type StudentAssessmentsResponseDto,
} from '../../lib/progressApi.ts';
import { AssessmentStatusBadge } from './AssessmentDetailModal.tsx';
import { ImprovementBadge } from './ProgressDetailHeader.tsx';
import {
  PronunciationBreakdownModal,
  type BreakdownSelection,
} from './PronunciationBreakdownModal.tsx';
import { PronunciationTrendChart } from './PronunciationTrendChart.tsx';

type BreakdownCategory = 'phoneme' | 'word';

interface PronunciationAnalysisViewProps {
  studentId: string;
  token: string;
  dateQuery: DateRangeQuery;
  periodLabel: string;
  averageAccuracy: number | null;
  validAssessmentCount: number;
  analytics: StudentAnalyticsResponseDto;
  refreshTrigger: number;
  onSelectAttempt: (attempt: PracticeAttemptDto) => void;
}

export function PronunciationAnalysisView({
  studentId,
  token,
  dateQuery,
  periodLabel,
  averageAccuracy,
  validAssessmentCount,
  analytics,
  refreshTrigger,
  onSelectAttempt,
}: PronunciationAnalysisViewProps) {
  const [breakdownCategory, setBreakdownCategory] = useState<BreakdownCategory>('phoneme');
  const [breakdownSelection, setBreakdownSelection] = useState<BreakdownSelection | null>(null);
  const [assessmentsRes, setAssessmentsRes] =
    useState<StudentAssessmentsResponseDto | null>(null);
  const [loadingAssessments, setLoadingAssessments] = useState(true);
  const [assessmentsError, setAssessmentsError] = useState<string | null>(null);
  const reqSeq = useRef(0);

  const loadAssessments = useCallback(async () => {
    const reqId = ++reqSeq.current;
    setLoadingAssessments(true);
    setAssessmentsError(null);
    try {
      const res = await fetchStudentAssessments(studentId, dateQuery, token);
      if (reqId !== reqSeq.current) return;
      setAssessmentsRes(res);
    } catch (err) {
      if (reqId !== reqSeq.current) return;
      setAssessmentsError(
        err instanceof Error ? err.message : 'Unable to load assessment records.',
      );
    } finally {
      if (reqId === reqSeq.current) {
        setLoadingAssessments(false);
      }
    }
  }, [dateQuery, studentId, token]);

  useEffect(() => {
    void loadAssessments();
  }, [loadAssessments, refreshTrigger]);

  const wordIndicators = analytics.improvementIndicators.filter(
    (item) => item.category === 'word',
  );
  const indicatorsToShow =
    wordIndicators.length > 0 ? wordIndicators : analytics.improvementIndicators;

  return (
    <div className="flex flex-col gap-6">
      {/* Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Average Valid Pronunciation Accuracy ({periodLabel})
            </span>
            {averageAccuracy !== null ? (
              <strong className="font-headline font-bold text-3xl text-primary tabular-nums">
                {averageAccuracy}%
              </strong>
            ) : (
              <strong className="font-headline font-semibold text-base text-on-surface-variant">
                No assessment data available
              </strong>
            )}
          </div>
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-secondary-container text-on-secondary-container shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </span>
        </div>

        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex flex-col justify-center">
          <span className="font-body text-xs text-on-surface-variant block">
            Valid AI Assessments Included
          </span>
          <strong className="font-headline font-bold text-2xl text-on-surface tabular-nums">
            {validAssessmentCount}{' '}
            {validAssessmentCount === 1 ? 'Valid Assessment' : 'Valid Assessments'}
          </strong>
        </div>
      </section>

      {/* A. Pronunciation Accuracy Trend */}
      <section
        aria-label="Pronunciation accuracy trend"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <h3 className="font-headline font-bold text-lg text-on-surface">
          Pronunciation Accuracy Trend
        </h3>
        <PronunciationTrendChart
          points={analytics.accuracyTrend}
          periodLabel={periodLabel}
        />
      </section>

      {/* B. Accuracy Breakdown with Category Toggle: By Phoneme / By Word */}
      <section
        aria-label="Accuracy breakdown by category"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            {breakdownCategory === 'phoneme'
              ? 'Accuracy by Phoneme'
              : 'Performance by Target Word'}
          </h3>

          <div
            role="tablist"
            aria-label="Switch accuracy category"
            className="inline-flex items-center p-1 rounded-full bg-surface-container-low"
          >
            <button
              type="button"
              role="tab"
              aria-selected={breakdownCategory === 'phoneme'}
              onClick={() => setBreakdownCategory('phoneme')}
              className={`min-h-[34px] px-4 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
                breakdownCategory === 'phoneme'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              By Phoneme
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={breakdownCategory === 'word'}
              onClick={() => setBreakdownCategory('word')}
              className={`min-h-[34px] px-4 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
                breakdownCategory === 'word'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              By Word
            </button>
          </div>
        </div>

        {breakdownCategory === 'phoneme' ? (
          analytics.phonemePerformance.length === 0 ? (
            <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
              No phoneme-level accuracy scores recorded during {periodLabel.toLowerCase()}.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {analytics.phonemePerformance.map((ph) => (
                <button
                  key={ph.phoneme}
                  type="button"
                  onClick={() => setBreakdownSelection({ kind: 'phoneme', item: ph })}
                  aria-label={`Phoneme ${ph.phoneme}, average ${ph.averageAccuracy ?? 'unavailable'}%, words: ${ph.words.join(', ')}. Click to view details.`}
                  className="group rounded-2xl bg-surface-container-low/70 hover:bg-primary-container/35 p-4 flex flex-col justify-between gap-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                >
                  <div className="w-full flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-extrabold text-xl text-on-surface">
                          {ph.phoneme}
                        </span>
                        <ArrowUpRight
                          className="w-3.5 h-3.5 text-primary opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="font-body text-xs text-on-surface-variant mt-0.5">
                        {ph.totalAssessments}{' '}
                        {ph.totalAssessments === 1 ? 'assessment' : 'assessments'}
                      </p>
                      {ph.words.length > 0 ? (
                        <p className="font-body text-xs text-on-surface mt-1">
                          Words:{' '}
                          <span className="font-headline font-semibold text-primary">
                            {ph.words.join(', ')}
                          </span>
                        </p>
                      ) : null}
                    </div>
                    <ImprovementBadge label={ph.indicator} />
                  </div>

                  {ph.averageAccuracy !== null ? (
                    <div className="w-full flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-on-surface-variant">
                          Latest:{' '}
                          <strong className="font-headline text-on-surface tabular-nums">
                            {ph.latestAccuracy !== null ? `${ph.latestAccuracy}%` : '—'}
                          </strong>
                        </span>
                        <span className="font-headline font-bold text-sm text-primary tabular-nums">
                          Avg {ph.averageAccuracy}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-surface-container-highest overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            ph.averageAccuracy >= 75
                              ? 'bg-success'
                              : ph.averageAccuracy >= 60
                                ? 'bg-primary'
                                : 'bg-warning'
                          }`}
                          style={{ width: `${ph.averageAccuracy}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                </button>
              ))}
            </div>
          )
        ) : analytics.targetWordPerformance.length === 0 ? (
          <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
            No target words have been practised during {periodLabel.toLowerCase()}.
          </div>
        ) : (
          <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Target Word
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Target Phoneme
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                    Attempts
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                    Latest Accuracy
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Average Accuracy
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Assessment Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {analytics.targetWordPerformance.map((row) => (
                  <tr
                    key={row.targetWord}
                    role="button"
                    tabIndex={0}
                    aria-label={`View assessment history for ${row.targetWord}`}
                    onClick={() => setBreakdownSelection({ kind: 'word', item: row })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setBreakdownSelection({ kind: 'word', item: row });
                      }
                    }}
                    className="hover:bg-primary-container/25 focus-visible:bg-primary-container/25 focus-visible:outline-none transition-colors cursor-pointer"
                  >
                    <td className="px-5 py-4 font-headline font-bold text-sm text-on-surface">
                      {row.targetWord}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-on-surface-variant">
                      {row.targetPhonemes.length > 0 ? row.targetPhonemes.join(' ') : '—'}
                    </td>
                    <td className="px-5 py-4 font-headline font-bold text-sm text-on-surface text-right tabular-nums">
                      {row.totalAttempts}
                    </td>
                    <td className="px-5 py-4 text-sm text-right tabular-nums">
                      {row.latestAccuracy !== null ? (
                        <span className="font-headline font-bold text-on-surface">
                          {row.latestAccuracy}%
                        </span>
                      ) : (
                        <span className="text-xs text-on-surface-variant italic">
                          Unavailable
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      {row.averageAccuracy !== null ? (
                        <div className="flex items-center gap-2.5 min-w-[130px]">
                          <div className="flex-1 h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.averageAccuracy >= 75
                                  ? 'bg-success'
                                  : row.averageAccuracy >= 60
                                    ? 'bg-primary'
                                    : 'bg-warning'
                              }`}
                              style={{ width: `${row.averageAccuracy}%` }}
                            />
                          </div>
                          <span className="font-headline font-bold text-sm text-primary tabular-nums">
                            {row.averageAccuracy}%
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-on-surface-variant italic">
                          Not assessed
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <AssessmentStatusBadge status={row.assessmentStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* C. Learning Improvement Indicators */}
      <section
        aria-label="Learning improvement indicators"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <h3 className="font-headline font-bold text-lg text-on-surface">
          Learning Improvement Indicators
        </h3>

        {indicatorsToShow.length === 0 ? (
          <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
            Indicators will appear once pronunciation activities or assessments are recorded.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {indicatorsToShow.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl bg-surface-container-low/70 p-4 flex flex-col justify-between gap-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="font-body text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                      {item.category === 'word' ? 'Target Word' : 'Assigned Activity'}
                    </span>
                    <h4 className="font-headline font-bold text-base text-on-surface">
                      {item.subject}
                    </h4>
                  </div>
                  <ImprovementBadge label={item.label} />
                </div>
                <p className="font-body text-xs text-on-surface-variant">{item.reason}</p>
                {item.metricText ? (
                  <p className="font-mono text-xs font-semibold text-primary">
                    {item.metricText}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* D. Detailed Assessment Results */}
      <section
        aria-label="Detailed assessment results"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <h3 className="font-headline font-bold text-lg text-on-surface">
          Detailed Assessment Results
        </h3>

        {assessmentsError ? (
          <div role="alert" className="p-4 rounded-2xl bg-error-container/70 text-on-error-container text-sm">
            {assessmentsError}
          </div>
        ) : loadingAssessments && !assessmentsRes ? (
          <div className="py-8 text-center text-sm text-on-surface-variant">
            Loading detailed assessment records...
          </div>
        ) : !assessmentsRes || assessmentsRes.assessments.length === 0 ? (
          <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
            No assessment records available for {periodLabel.toLowerCase()}.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {assessmentsRes.assessments.map((rec) => {
              const hasValidScore =
                rec.assessmentStatus === 'Assessed' && rec.accuracyScore !== null;

              return (
                <article
                  key={rec.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`View assessment details for ${rec.targetWord}`}
                  onClick={() => onSelectAttempt(rec)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectAttempt(rec);
                    }
                  }}
                  className="rounded-2xl bg-surface-container-low/60 hover:bg-primary-container/25 p-4 flex flex-col gap-2.5 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h4 className="font-headline font-bold text-base text-on-surface">
                        &ldquo;{rec.targetWord}&rdquo;
                      </h4>
                      <span className="text-xs text-on-surface-variant">
                        {formatDateTime(rec.attemptedAt)}
                      </span>
                      {rec.durationSeconds !== null ? (
                        <span className="font-mono text-xs text-on-surface-variant">
                          · {formatDurationSeconds(rec.durationSeconds)}
                        </span>
                      ) : null}
                      {rec.audioUrl ? (
                        <span className="inline-flex items-center gap-1 text-xs text-primary font-semibold">
                          <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Audio available</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-3">
                      <AssessmentStatusBadge status={rec.assessmentStatus} />
                      {hasValidScore ? (
                        <span className="font-headline font-extrabold text-lg text-primary tabular-nums">
                          {rec.accuracyScore}%
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Only render phoneme/word scores when actually stored */}
                  {(rec.wordLevelAccuracy && rec.wordLevelAccuracy.length > 0) ||
                  (rec.phonemeLevelAccuracy && rec.phonemeLevelAccuracy.length > 0) ? (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {rec.wordLevelAccuracy?.map((w, idx) => (
                        <span key={`w-${idx}`} className="font-semibold text-on-surface">
                          Word {w.word}:{' '}
                          <span className="text-primary">
                            {w.accuracy !== null ? `${w.accuracy}%` : '—'}
                          </span>
                        </span>
                      ))}
                      {rec.phonemeLevelAccuracy?.map((ph, idx) => (
                        <span key={`p-${idx}`} className="font-mono text-on-surface">
                          {ph.phoneme}{' '}
                          <strong className="text-primary">
                            {ph.accuracy !== null ? `${ph.accuracy}%` : '—'}
                          </strong>
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {rec.feedback ? (
                    <p className="font-body text-xs text-on-surface-variant">{rec.feedback}</p>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <PronunciationBreakdownModal
        selection={breakdownSelection}
        allAssessments={assessmentsRes?.assessments ?? []}
        token={token}
        onClose={() => setBreakdownSelection(null)}
      />
    </div>
  );
}
