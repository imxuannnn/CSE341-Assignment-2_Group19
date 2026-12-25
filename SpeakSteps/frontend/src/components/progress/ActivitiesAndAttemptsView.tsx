import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, BookOpenCheck, Clock, Search, X } from 'lucide-react';
import {
  fetchStudentAttempts,
  formatDateTime,
  formatDurationSeconds,
  type ActivityCompletionOverviewDto,
  type ActivityCompletionStatus,
  type ActivityProgressItemDto,
  type DateRangeQuery,
  type PracticeAttemptDto,
} from '../../lib/progressApi.ts';
import { ActivityAttemptsModal } from './ActivityAttemptsModal.tsx';
import { AssessmentStatusBadge } from './AssessmentDetailModal.tsx';
import { ActivityStatusBadge } from './ProgressDetailHeader.tsx';

type StatusFilter = 'All' | ActivityCompletionStatus;
type SortMode = 'newest' | 'oldest' | 'highest';

interface ActivitiesAndAttemptsViewProps {
  studentId: string;
  studentName: string;
  token: string;
  dateQuery: DateRangeQuery;
  periodLabel: string;
  completion: ActivityCompletionOverviewDto;
  practiceTime: {
    available: boolean;
    totalSeconds: number | null;
  };
  refreshTrigger: number;
}

export function ActivitiesAndAttemptsView({
  studentId,
  studentName,
  token,
  dateQuery,
  periodLabel,
  completion,
  practiceTime,
  refreshTrigger,
}: ActivitiesAndAttemptsViewProps) {
  const [allPeriodAttempts, setAllPeriodAttempts] = useState<PracticeAttemptDto[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(true);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [wordSearch, setWordSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [selectedActivity, setSelectedActivity] = useState<ActivityProgressItemDto | null>(
    null,
  );

  const reqSeq = useRef(0);

  const loadAllAttempts = useCallback(async () => {
    const reqId = ++reqSeq.current;
    setLoadingAttempts(true);
    setAttemptsError(null);
    try {
      const res = await fetchStudentAttempts(
        studentId,
        {
          ...dateQuery,
          sort: 'newest',
          viewAll: true,
        },
        token,
      );
      if (reqId !== reqSeq.current) return;
      setAllPeriodAttempts(res.items);
    } catch (err) {
      if (reqId !== reqSeq.current) return;
      setAttemptsError(
        err instanceof Error ? err.message : 'Unable to load practice attempts.',
      );
    } finally {
      if (reqId === reqSeq.current) {
        setLoadingAttempts(false);
      }
    }
  }, [dateQuery, studentId, token]);

  useEffect(() => {
    void loadAllAttempts();
  }, [loadAllAttempts, refreshTrigger]);

  // Group attempts by activityId (with fallback match by targetWord)
  const attemptsByActivity = useMemo(() => {
    const map = new Map<string, PracticeAttemptDto[]>();
    for (const att of allPeriodAttempts) {
      const list = map.get(att.activityId) ?? [];
      list.push(att);
      map.set(att.activityId, list);
    }
    return map;
  }, [allPeriodAttempts]);

  const filteredAndSorted = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    const list = completion.activities.filter((act) => {
      if (statusFilter !== 'All' && act.status !== statusFilter) return false;
      if (!q) return true;
      const wordText =
        act.targetWords && act.targetWords.length > 0
          ? act.targetWords.join(' ').toLowerCase()
          : act.title.toLowerCase();
      return wordText.includes(q) || act.title.toLowerCase().includes(q);
    });

    return list.slice().sort((a, b) => {
      if (sortMode === 'highest') {
        const ha = a.highestAccuracy ?? -1;
        const hb = b.highestAccuracy ?? -1;
        if (hb !== ha) return hb - ha;
      }
      const ta = a.lastPracticedAt ? new Date(a.lastPracticedAt).getTime() : 0;
      const tb = b.lastPracticedAt ? new Date(b.lastPracticedAt).getTime() : 0;
      if (sortMode === 'oldest') {
        if (ta === 0 && tb === 0) return a.title.localeCompare(b.title);
        if (ta === 0) return 1;
        if (tb === 0) return -1;
        return ta - tb;
      }
      return tb - ta;
    });
  }, [completion.activities, sortMode, statusFilter, wordSearch]);

  const selectedAttempts = useMemo(() => {
    if (!selectedActivity) return [];
    const byId = attemptsByActivity.get(selectedActivity.activityId);
    if (byId && byId.length > 0) return byId;
    const words = new Set(
      (selectedActivity.targetWords.length > 0
        ? selectedActivity.targetWords
        : [selectedActivity.title]
      ).map((w) => w.toLowerCase()),
    );
    return allPeriodAttempts.filter((att) => words.has(att.targetWord.toLowerCase()));
  }, [allPeriodAttempts, attemptsByActivity, selectedActivity]);

  const cycleSortMode = () => {
    setSortMode((prev) =>
      prev === 'newest' ? 'oldest' : prev === 'oldest' ? 'highest' : 'newest',
    );
  };

  const sortLabel =
    sortMode === 'newest'
      ? 'Newest'
      : sortMode === 'oldest'
        ? 'Oldest'
        : 'Highest Accuracy';

  if (completion.totalAssigned === 0 && allPeriodAttempts.length === 0) {
    return (
      <section className="bg-surface-container-lowest rounded-3xl p-10 text-center shadow-sm flex flex-col items-center gap-3">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
          <BookOpenCheck className="w-6 h-6" aria-hidden="true" />
        </span>
        <h3 className="font-headline font-bold text-lg text-on-surface">
          No Activities or Attempts Yet
        </h3>
        <p className="font-body text-sm text-on-surface-variant max-w-md">
          Assigned pronunciation words and practice attempts will appear here once available for
          this student.
        </p>
      </section>
    );
  }

  const filterTabs: Array<{ id: StatusFilter; label: string }> = [
    { id: 'All', label: `All (${completion.totalAssigned})` },
    { id: 'Completed', label: `Completed (${completion.completed})` },
    { id: 'In Progress', label: `In Progress (${completion.inProgress})` },
    { id: 'Not Started', label: `Not Started (${completion.notStarted})` },
  ];

  return (
    <div className="flex flex-col gap-5">
      {practiceTime.available ? (
        <div className="bg-surface-container-lowest rounded-3xl px-6 py-4 shadow-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-primary-container text-on-primary-container shrink-0">
              <Clock className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <span className="font-body text-xs text-on-surface-variant block">
                Total Recorded Practice Time ({periodLabel})
              </span>
              <strong className="font-headline font-bold text-xl text-on-surface tabular-nums">
                {formatDurationSeconds(practiceTime.totalSeconds)}
              </strong>
            </div>
          </div>
          <span className="font-body text-xs text-on-surface-variant">
            Click any row to view attempts, audio &amp; feedback
          </span>
        </div>
      ) : null}

      <section
        aria-label="Activities and practice history"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Filter by completion status"
          >
            {filterTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[36px] px-4 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
                    active
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={wordSearch}
                onChange={(e) => setWordSearch(e.target.value)}
                placeholder="Search word..."
                aria-label="Search by word"
                className="min-h-[38px] w-48 sm:w-56 pl-9 pr-8 rounded-full border border-outline-variant text-xs focus:border-primary focus:outline-none"
              />
              {wordSearch ? (
                <button
                  type="button"
                  onClick={() => setWordSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={cycleSortMode}
              className="min-h-[38px] px-4 rounded-full bg-surface-container-low hover:bg-primary-container font-headline font-bold text-xs text-on-surface inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sort: {sortLabel}</span>
            </button>
          </div>
        </div>

        {attemptsError ? (
          <div role="alert" className="p-4 rounded-2xl bg-error-container/70 text-on-error-container text-sm">
            {attemptsError}
          </div>
        ) : null}

        <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Word
                </th>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Date
                </th>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                  Highest Accuracy
                </th>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Latest Attempt
                </th>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                  Attempts
                </th>
                <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loadingAttempts && completion.activities.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-on-surface-variant">
                    Loading activities and practice attempts...
                  </td>
                </tr>
              ) : filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-on-surface-variant">
                    No words match your current filter.
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map((act) => {
                  const displayWord =
                    act.targetWords && act.targetWords.length > 0
                      ? act.targetWords.join(', ')
                      : act.title;

                  return (
                    <tr
                      key={act.activityId}
                      role="button"
                      tabIndex={0}
                      aria-label={`View practice attempts for ${displayWord}`}
                      onClick={() => setSelectedActivity(act)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedActivity(act);
                        }
                      }}
                      className="hover:bg-primary-container/25 focus-visible:bg-primary-container/25 focus-visible:outline-none transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-4 font-headline font-bold text-sm text-on-surface">
                        {displayWord}
                      </td>
                      <td className="px-5 py-4 font-body text-xs text-on-surface-variant whitespace-nowrap">
                        {act.lastPracticedAt
                          ? formatDateTime(act.lastPracticedAt)
                          : 'Not practised yet'}
                      </td>
                      <td className="px-5 py-4 text-right tabular-nums whitespace-nowrap">
                        {act.highestAccuracy !== null ? (
                          <span className="font-headline font-bold text-sm text-primary">
                            {act.highestAccuracy}%
                          </span>
                        ) : (
                          <span className="text-xs text-on-surface-variant italic">
                            Unavailable
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {act.latestAssessmentStatus ? (
                          <div className="inline-flex items-center gap-2">
                            <AssessmentStatusBadge status={act.latestAssessmentStatus} />
                            {act.latestAssessmentStatus === 'Assessed' &&
                            act.latestAccuracy !== null ? (
                              <span className="font-headline font-bold text-xs text-on-surface tabular-nums">
                                {act.latestAccuracy}%
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-on-surface-variant italic">
                            No attempts
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right font-headline font-bold text-sm text-on-surface tabular-nums">
                        {act.attemptsInPeriod}
                      </td>
                      <td className="px-5 py-4">
                        <ActivityStatusBadge status={act.status} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ActivityAttemptsModal
        activity={selectedActivity}
        attempts={selectedAttempts}
        studentName={studentName}
        token={token}
        onClose={() => setSelectedActivity(null)}
      />
    </div>
  );
}
