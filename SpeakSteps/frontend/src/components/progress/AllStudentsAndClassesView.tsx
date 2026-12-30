import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Award,
  BookOpenCheck,
  Calendar,
  FileText,
  GraduationCap,
  Mic,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  type AllProgressOverviewResponseDto,
  type DateRangePreset,
} from '../../lib/progressApi.ts';
import { AvatarImage } from '../AvatarImage.tsx';
import { DATE_RANGE_OPTIONS } from './ProgressDetailHeader.tsx';

interface AllStudentsAndClassesViewProps {
  overview: AllProgressOverviewResponseDto | null;
  loading: boolean;
  error: string | null;
  selectedClassId: string | null;
  rangePreset: DateRangePreset;
  customStartDate: string;
  customEndDate: string;
  customRangeError: string | null;
  onChangeRangePreset: (preset: DateRangePreset) => void;
  onChangeCustomStartDate: (val: string) => void;
  onChangeCustomEndDate: (val: string) => void;
  onClearCustomDates: () => void;
  onRefresh: () => void;
  onSelectClass: (classId: string) => void;
  onBackToAllClasses: () => void;
  onSelectStudent: (studentId: string, classId: string) => void;
  onGenerateReport: (params: { reportType: 'class' | 'individual'; classId?: string | null }) => void;
}

export function AllStudentsAndClassesView({
  overview,
  loading,
  error,
  selectedClassId,
  rangePreset,
  customStartDate,
  customEndDate,
  customRangeError,
  onChangeRangePreset,
  onChangeCustomStartDate,
  onChangeCustomEndDate,
  onClearCustomDates,
  onRefresh,
  onSelectClass,
  onBackToAllClasses,
  onSelectStudent,
  onGenerateReport,
}: AllStudentsAndClassesViewProps) {
  const [studentSearch, setStudentSearch] = useState('');

  const selectedClass = useMemo(
    () =>
      selectedClassId && overview
        ? overview.classes.find((c) => c.classId === selectedClassId) ?? null
        : null,
    [overview, selectedClassId],
  );

  const visibleStudents = useMemo(() => {
    if (!overview) return [];
    const base = selectedClassId
      ? overview.students.filter((s) => (s.classId || 'unassigned') === selectedClassId)
      : overview.students;

    const q = studentSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q),
    );
  }, [overview, selectedClassId, studentSearch]);

  return (
    <div className="flex flex-col gap-6">
      {/* Top Filter & Navigation Bar */}
      <section
        aria-label="Progress overview filters"
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-5 shadow-sm flex flex-col gap-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {selectedClass ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onBackToAllClasses}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-xs transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>All Classes &amp; Students</span>
              </button>
              <div className="flex items-center gap-2">
                <h2 className="font-headline font-bold text-xl text-on-surface">
                  {selectedClass.name}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low font-mono text-xs font-semibold text-on-surface-variant">
                  {selectedClass.classCode}
                </span>
              </div>
            </div>
          ) : (
            <h2 className="font-headline font-bold text-lg text-on-surface">
              All Classes &amp; Students
            </h2>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onGenerateReport({
                  reportType: 'class',
                  classId: selectedClass ? selectedClass.classId : null,
                })
              }
              disabled={Boolean(customRangeError)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-primary text-on-primary font-headline font-bold text-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{selectedClass ? 'Generate Class Report' : 'Generate Report'}</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading || Boolean(customRangeError)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Reporting Period Bar */}
        <div className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-body font-semibold text-xs text-on-surface-variant mr-1">
              <Calendar className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>Period:</span>
            </span>
            {DATE_RANGE_OPTIONS.map((opt) => {
              const active = rangePreset === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeRangePreset(opt.value)}
                  className={`min-h-[34px] px-3 rounded-full font-headline font-bold text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {overview ? (
            <span className="font-body text-xs text-on-surface-variant tabular-nums">
              {selectedClass
                ? `${selectedClass.studentCount} ${
                    selectedClass.studentCount === 1 ? 'student' : 'students'
                  }`
                : `${overview.overall.totalStudents} students · ${overview.overall.totalClasses} classes`}
            </span>
          ) : null}
        </div>

        {rangePreset === 'custom' ? (
          <div className="pt-2.5 border-t border-outline-variant/60 flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                Start Date
              </span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => onChangeCustomStartDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                End Date
              </span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => onChangeCustomEndDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
              />
            </label>
            {customStartDate || customEndDate ? (
              <button
                type="button"
                onClick={onClearCustomDates}
                className="min-h-[38px] px-4 rounded-full bg-surface-container-low text-on-surface-variant font-headline font-bold text-xs cursor-pointer"
              >
                Clear Dates
              </button>
            ) : null}
            {customRangeError ? (
              <p role="alert" className="font-body text-xs text-error font-semibold">
                {customRangeError}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {error ? (
        <div
          role="alert"
          className="bg-error-container/70 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-error shrink-0" aria-hidden="true" />
            <span className="font-body text-sm text-on-surface">{error}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[38px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading && !overview ? (
        <div
          role="status"
          className="bg-surface-container-lowest rounded-3xl p-12 text-center shadow-sm flex flex-col items-center gap-3"
        >
          <RefreshCw className="w-7 h-7 text-primary animate-spin" aria-hidden="true" />
          <p className="font-headline font-bold text-base text-on-surface">
            Loading class and student progress...
          </p>
        </div>
      ) : null}

      {overview && overview.students.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-3xl p-12 text-center shadow-sm flex flex-col items-center gap-3">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
            <GraduationCap className="w-7 h-7" aria-hidden="true" />
          </span>
          <h3 className="font-headline font-bold text-xl text-on-surface">
            No Assigned Students Yet
          </h3>
          <p className="font-body text-sm text-on-surface-variant max-w-md">
            Students assigned to your classes will appear here.
          </p>
        </div>
      ) : null}

      {overview && overview.students.length > 0 ? (
        <>
          {/* Summary Strip (Overall OR Selected Class) */}
          <section
            aria-label="Aggregated progress metrics"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-3">
              <div>
                <span className="font-body text-xs text-on-surface-variant block">
                  {selectedClass ? 'Students in Class' : 'Total Students'}
                </span>
                <strong className="font-headline font-extrabold text-3xl text-on-surface tabular-nums">
                  {selectedClass ? selectedClass.studentCount : overview.overall.totalStudents}
                </strong>
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-primary-container text-on-primary-container shrink-0">
                <Users className="w-5 h-5" aria-hidden="true" />
              </span>
            </div>

            <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-3">
              <div>
                <span className="font-body text-xs text-on-surface-variant block">
                  Activity Completion
                </span>
                <strong className="font-headline font-extrabold text-3xl text-success tabular-nums">
                  {(selectedClass
                    ? selectedClass.completionRatePct
                    : overview.overall.completionRatePct) !== null
                    ? `${
                        selectedClass
                          ? selectedClass.completionRatePct
                          : overview.overall.completionRatePct
                      }%`
                    : '—'}
                </strong>
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-success-container text-on-success-container shrink-0">
                <BookOpenCheck className="w-5 h-5" aria-hidden="true" />
              </span>
            </div>

            <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-3">
              <div>
                <span className="font-body text-xs text-on-surface-variant block">
                  Practice Attempts
                </span>
                <strong className="font-headline font-extrabold text-3xl text-on-surface tabular-nums">
                  {selectedClass ? selectedClass.totalAttempts : overview.overall.totalAttempts}
                </strong>
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-tertiary-container text-on-tertiary-container shrink-0">
                <Mic className="w-5 h-5" aria-hidden="true" />
              </span>
            </div>

            <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-3">
              <div>
                <span className="font-body text-xs text-on-surface-variant block">
                  Average Accuracy
                </span>
                {(selectedClass
                  ? selectedClass.averageAccuracy
                  : overview.overall.averageAccuracy) !== null ? (
                  <strong className="font-headline font-extrabold text-3xl text-primary tabular-nums">
                    {selectedClass
                      ? selectedClass.averageAccuracy
                      : overview.overall.averageAccuracy}
                    %
                  </strong>
                ) : (
                  <strong className="font-headline font-semibold text-sm text-on-surface-variant">
                    No AI assessments
                  </strong>
                )}
              </div>
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-secondary-container text-on-secondary-container shrink-0">
                <Sparkles className="w-5 h-5" aria-hidden="true" />
              </span>
            </div>
          </section>

          {/* Level 1: Progress by Class (Clickable Class Cards) */}
          {!selectedClass ? (
            <section aria-label="Progress by class" className="flex flex-col gap-3">
              <h3 className="font-headline font-bold text-lg text-on-surface">
                Progress by Class
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {overview.classes.map((cls) => (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => onSelectClass(cls.classId)}
                    aria-label={`Open class ${cls.name} (${cls.studentCount} students)`}
                    className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-3xl p-5 shadow-sm hover:shadow-md text-left flex flex-col justify-between gap-4 transition-all focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                  >
                    <div className="w-full flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-headline font-bold text-base text-on-surface truncate">
                            {cls.name}
                          </h4>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-surface-container-low text-on-surface-variant">
                            {cls.classCode}
                          </span>
                        </div>
                        <p className="font-body text-xs text-on-surface-variant mt-0.5">
                          {cls.studentCount} {cls.studentCount === 1 ? 'student' : 'students'}
                          {cls.teacherName ? ` · ${cls.teacherName}` : ''}
                        </p>
                      </div>
                      <ArrowUpRight
                        className="w-4 h-4 text-primary shrink-0 group-hover:translate-x-0.5 transition-transform"
                        aria-hidden="true"
                      />
                    </div>

                    {/* Visual Completion Bar */}
                    <div className="w-full flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-on-surface-variant">Completion</span>
                        <span className="font-headline font-bold text-on-surface tabular-nums">
                          {cls.completionRatePct !== null ? `${cls.completionRatePct}%` : '—'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                        <div
                          className="h-full bg-success rounded-full transition-all"
                          style={{ width: `${cls.completionRatePct ?? 0}%` }}
                        />
                      </div>
                    </div>

                    <div className="w-full flex items-center justify-between text-xs pt-2 border-t border-outline-variant/60">
                      <span className="text-on-surface-variant tabular-nums">
                        {cls.totalAttempts} {cls.totalAttempts === 1 ? 'attempt' : 'attempts'}
                      </span>
                      <span className="font-headline font-bold text-primary tabular-nums">
                        {cls.averageAccuracy !== null
                          ? `Avg ${cls.averageAccuracy}%`
                          : 'No AI assessments'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Students List (All Students OR Students in Selected Class) */}
          <section
            aria-label="Students progress list"
            className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-headline font-bold text-lg text-on-surface">
                {selectedClass ? `Students in ${selectedClass.name}` : 'All Students'}
              </h3>

              <div className="relative">
                <Search
                  className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student..."
                  aria-label="Search students"
                  className="min-h-[38px] w-52 sm:w-64 pl-9 pr-8 rounded-full border border-outline-variant text-xs focus:border-primary focus:outline-none"
                />
                {studentSearch ? (
                  <button
                    type="button"
                    onClick={() => setStudentSearch('')}
                    aria-label="Clear student search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                      Student
                    </th>
                    {!selectedClass ? (
                      <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                        Class
                      </th>
                    ) : null}
                    <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                      Completion
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                      Attempts
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                      Avg Accuracy
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                      Rewards
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {visibleStudents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={selectedClass ? 5 : 6}
                        className="px-5 py-8 text-center text-sm text-on-surface-variant"
                      >
                        No students match your search.
                      </td>
                    </tr>
                  ) : (
                    visibleStudents.map((stu) => (
                      <tr
                        key={stu.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`View progress for ${stu.name}`}
                        onClick={() =>
                          onSelectStudent(stu.id, stu.classId || 'unassigned')
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectStudent(stu.id, stu.classId || 'unassigned');
                          }
                        }}
                        className="hover:bg-primary-container/25 focus-visible:bg-primary-container/25 focus-visible:outline-none transition-colors cursor-pointer"
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <AvatarImage
                              avatar={stu.avatar}
                              alt={stu.name}
                              sizeClass="w-9 h-9"
                            />
                            <div>
                              <p className="font-headline font-bold text-sm text-on-surface">
                                {stu.name}
                              </p>
                              <p className="font-mono text-xs text-on-surface-variant">
                                {stu.studentId}
                              </p>
                            </div>
                          </div>
                        </td>
                        {!selectedClass ? (
                          <td className="px-5 py-4 font-body text-xs text-on-surface-variant">
                            {stu.className}
                          </td>
                        ) : null}
                        <td className="px-5 py-4">
                          {stu.completionRatePct !== null ? (
                            <div className="flex items-center gap-2 min-w-[110px]">
                              <div className="flex-1 h-2 rounded-full bg-surface-container-high overflow-hidden">
                                <div
                                  className="h-full bg-success rounded-full"
                                  style={{ width: `${stu.completionRatePct}%` }}
                                />
                              </div>
                              <span className="font-headline font-bold text-xs text-on-surface tabular-nums">
                                {stu.completionRatePct}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-on-surface-variant italic">
                              No activities
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right font-headline font-bold text-sm text-on-surface tabular-nums">
                          {stu.totalPracticeAttempts}
                        </td>
                        <td className="px-5 py-4 text-right tabular-nums">
                          {stu.averageAccuracy !== null ? (
                            <span className="font-headline font-bold text-sm text-primary">
                              {stu.averageAccuracy}%
                            </span>
                          ) : (
                            <span className="text-xs text-on-surface-variant italic">
                              Unavailable
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2.5 text-xs font-headline font-bold tabular-nums">
                            <span className="inline-flex items-center gap-1 text-warning">
                              <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                              <span>{stu.totalStars}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 text-on-surface-variant">
                              <Award className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{stu.badgesCount}</span>
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
