import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  Mic,
  Search,
  X,
} from 'lucide-react';
import {
  fetchStudentAttempts,
  formatDateTime,
  formatDurationSeconds,
  type DateRangeQuery,
  type PaginatedAttemptsResponseDto,
  type PracticeAttemptDto,
} from '../../lib/progressApi.ts';
import { AssessmentStatusBadge } from './AssessmentDetailModal.tsx';

const ATTEMPT_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All Assessment Statuses' },
  { value: 'Assessed', label: 'Assessed' },
  { value: 'Pending Assessment', label: 'Pending Assessment' },
  { value: 'Inconclusive', label: 'Inconclusive' },
  { value: 'Failed', label: 'Failed' },
  { value: 'Not Assessed', label: 'Not Assessed' },
];

interface AttemptsDetailViewProps {
  studentId: string;
  token: string;
  dateQuery: DateRangeQuery;
  periodLabel: string;
  totalAttemptsInPeriod: number;
  practiceTime: {
    available: boolean;
    totalSeconds: number | null;
  };
  refreshTrigger: number;
  onSelectAttempt: (attempt: PracticeAttemptDto) => void;
}

export function AttemptsDetailView({
  studentId,
  token,
  dateQuery,
  periodLabel,
  totalAttemptsInPeriod,
  practiceTime,
  refreshTrigger,
  onSelectAttempt,
}: AttemptsDetailViewProps) {
  const [attemptsData, setAttemptsData] = useState<PaginatedAttemptsResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wordSearch, setWordSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [viewAll, setViewAll] = useState(false);

  const reqSeq = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(wordSearch.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [wordSearch]);

  // Reset pagination when student or date filter changes
  useEffect(() => {
    setPage(1);
  }, [studentId, dateQuery.range, dateQuery.startDate, dateQuery.endDate]);

  const loadAttempts = useCallback(async () => {
    const reqId = ++reqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStudentAttempts(
        studentId,
        {
          ...dateQuery,
          search: debouncedSearch,
          status: statusFilter,
          sort: sortOrder,
          page,
          pageSize: 10,
          viewAll,
        },
        token,
      );
      if (reqId !== reqSeq.current) return;
      setAttemptsData(res);
    } catch (err) {
      if (reqId !== reqSeq.current) return;
      setError(
        err instanceof Error ? err.message : 'Unable to load practice attempt history.',
      );
    } finally {
      if (reqId === reqSeq.current) {
        setLoading(false);
      }
    }
  }, [dateQuery, debouncedSearch, page, sortOrder, statusFilter, studentId, token, viewAll]);

  useEffect(() => {
    void loadAttempts();
  }, [loadAttempts, refreshTrigger]);

  return (
    <div className="flex flex-col gap-6">
      {/* Summary Strip (including Total Practice Time strictly when actual duration records exist) */}
      <section
        aria-label="Practice attempts summary"
        className={`grid grid-cols-1 ${
          practiceTime.available ? 'sm:grid-cols-2' : ''
        } gap-4`}
      >
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Practice Attempts ({periodLabel})
            </span>
            <strong className="font-headline font-bold text-2xl text-on-surface tabular-nums">
              {totalAttemptsInPeriod}{' '}
              {totalAttemptsInPeriod === 1 ? 'Attempt' : 'Attempts'}
            </strong>
          </div>
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-tertiary-container text-on-tertiary-container shrink-0">
            <Mic className="w-5 h-5" aria-hidden="true" />
          </span>
        </div>

        {practiceTime.available ? (
          <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
            <div>
              <span className="font-body text-xs text-on-surface-variant block">
                Total Recorded Practice Time ({periodLabel})
              </span>
              <strong className="font-headline font-bold text-2xl text-on-surface tabular-nums">
                {formatDurationSeconds(practiceTime.totalSeconds)}
              </strong>
            </div>
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-primary-container text-on-primary-container shrink-0">
              <Clock className="w-5 h-5" aria-hidden="true" />
            </span>
          </div>
        ) : null}
      </section>

      {/* Full Practice Attempt History Table */}
      <section
        aria-label="Practice attempt history"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            All Practice Attempts
          </h3>

          {attemptsData && attemptsData.totalItems > 10 ? (
            <button
              type="button"
              onClick={() => {
                setViewAll((v) => !v);
                setPage(1);
              }}
              className="min-h-[38px] px-4 rounded-full bg-surface-container-low border border-outline-variant font-headline font-bold text-xs text-on-surface hover:bg-primary-container cursor-pointer"
            >
              {viewAll
                ? 'Show Paginated View'
                : `Show All (${attemptsData.totalItems})`}
            </button>
          ) : null}
        </div>

        {/* Search, Status Filter, and Sort Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={wordSearch}
              onChange={(e) => setWordSearch(e.target.value)}
              placeholder="Search by target word or activity..."
              aria-label="Search attempts by target word"
              className="w-full min-h-[44px] pl-10 pr-9 rounded-xl border border-outline-variant text-sm focus:border-primary focus:outline-none"
            />
            {wordSearch ? (
              <button
                type="button"
                onClick={() => setWordSearch('')}
                aria-label="Clear target word search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          <div className="lg:col-span-4 relative flex items-center">
            <Filter
              className="w-4 h-4 text-on-surface-variant absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by assessment status"
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest focus:border-primary focus:outline-none"
            >
              {ATTEMPT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <button
              type="button"
              onClick={() => {
                setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'));
                setPage(1);
              }}
              className="w-full min-h-[44px] px-4 rounded-xl border border-outline-variant bg-surface-container-low hover:bg-primary-container font-headline font-bold text-xs text-on-surface inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowUpDown className="w-4 h-4" aria-hidden="true" />
              <span>Sort: {sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
            </button>
          </div>
        </div>

        {error ? (
          <div role="alert" className="p-4 rounded-2xl bg-error-container/70 text-on-error-container text-sm">
            {error}
          </div>
        ) : null}

        <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Target Word
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Related Activity
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Attempt Date
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Attempt Status
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Assessment Status
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                  Accuracy
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Feedback
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading && !attemptsData ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-sm text-on-surface-variant">
                    Loading practice attempts...
                  </td>
                </tr>
              ) : !attemptsData || attemptsData.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-sm text-on-surface-variant">
                    {debouncedSearch || statusFilter !== 'all'
                      ? 'No practice attempts match your current search or status filter.'
                      : 'No synchronised practice attempts recorded in this reporting period.'}
                  </td>
                </tr>
              ) : (
                attemptsData.items.map((att) => (
                  <tr key={att.id} className="hover:bg-surface-container-low/50">
                    <td className="px-4 py-4 font-headline font-bold text-sm text-on-surface whitespace-nowrap">
                      {att.targetWord}
                    </td>
                    <td className="px-4 py-4 font-body text-sm text-on-surface-variant">
                      {att.activityName}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface-variant whitespace-nowrap">
                      {formatDateTime(att.attemptedAt)}
                    </td>
                    <td className="px-4 py-4">
                      <span className="font-body text-xs font-semibold text-on-surface-variant whitespace-nowrap">
                        {att.attemptStatus}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <AssessmentStatusBadge status={att.assessmentStatus} />
                    </td>
                    <td className="px-4 py-4 text-right tabular-nums whitespace-nowrap">
                      {att.assessmentStatus === 'Assessed' && att.accuracyScore !== null ? (
                        <span className="font-headline font-bold text-sm text-primary">
                          {att.accuracyScore}%
                        </span>
                      ) : (
                        <span className="text-xs text-on-surface-variant italic">
                          Unavailable
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 font-body text-xs text-on-surface-variant max-w-xs truncate">
                      {att.feedback || '—'}
                    </td>
                    <td className="px-4 py-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectAttempt(att)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>View Details</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {attemptsData && !attemptsData.viewAll && attemptsData.totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-sm">
            <span className="font-body text-xs text-on-surface-variant">
              Page {attemptsData.page} of {attemptsData.totalPages} ({attemptsData.totalItems}{' '}
              total attempts)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={attemptsData.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 min-h-[38px] px-4 rounded-full bg-surface-container-low border border-outline-variant font-headline font-bold text-xs disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={attemptsData.page >= attemptsData.totalPages}
                onClick={() => setPage((p) => Math.min(attemptsData.totalPages, p + 1))}
                className="inline-flex items-center gap-1 min-h-[38px] px-4 rounded-full bg-surface-container-low border border-outline-variant font-headline font-bold text-xs disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
