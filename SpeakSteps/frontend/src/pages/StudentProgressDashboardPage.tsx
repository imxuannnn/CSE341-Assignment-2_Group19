import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Award,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ChevronDown,
  FileText,
  GraduationCap,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  UserCheck,
  X,
} from 'lucide-react';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import { ActivitiesAndAttemptsView } from '../components/progress/ActivitiesAndAttemptsView.tsx';
import { AllStudentsAndClassesView } from '../components/progress/AllStudentsAndClassesView.tsx';
import { AssessmentDetailModal } from '../components/progress/AssessmentDetailModal.tsx';
import {
  AccuracyMiniSparkline,
  CompletionDonutChart,
  RewardsMilestoneChart,
} from '../components/progress/OverviewCardCharts.tsx';
import {
  DATE_RANGE_OPTIONS,
  ProgressDetailHeader,
} from '../components/progress/ProgressDetailHeader.tsx';
import { PronunciationAnalysisView } from '../components/progress/PronunciationAnalysisView.tsx';
import {
  ReportGeneratorView,
  type ReportKind,
} from '../components/progress/ReportGeneratorView.tsx';
import { RewardsDetailView } from '../components/progress/RewardsDetailView.tsx';
import {
  fetchAllProgressOverview,
  fetchAuthorizedProgressStudents,
  fetchStudentAnalytics,
  fetchStudentProgress,
  type AllProgressOverviewResponseDto,
  type AuthorizedStudentListItem,
  type DateRangePreset,
  type DateRangeQuery,
  type PracticeAttemptDto,
  type StudentAnalyticsResponseDto,
  type StudentProgressResponseDto,
} from '../lib/progressApi.ts';
import type { LearningLevel, StudentProfile } from '../types.ts';

interface StudentProgressDashboardPageProps {
  token: string;
  students: StudentProfile[];
  initialSelectedStudentId?: string | null;
  onViewStudentProfile?: (student: StudentProfile) => void;
  onRefreshWorkspace?: () => Promise<void>;
}

export type ProgressSubView =
  | 'overview'
  | 'activities-attempts'
  | 'pronunciation'
  | 'rewards';

export function StudentProgressDashboardPage({
  token,
  students: workspaceStudents,
  initialSelectedStudentId,
  onViewStudentProfile,
  onRefreshWorkspace,
}: StudentProgressDashboardPageProps) {
  // --- 3-Level Drill-Down Scope ('all' | 'class' | 'student') ---
  const [dashboardScope, setDashboardScope] = useState<'all' | 'class' | 'student'>(
    initialSelectedStudentId ? 'student' : 'all',
  );
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);

  // --- All Students & Classes Overview State ---
  const [allOverviewData, setAllOverviewData] =
    useState<AllProgressOverviewResponseDto | null>(null);
  const [loadingAllOverview, setLoadingAllOverview] = useState(false);
  const [allOverviewError, setAllOverviewError] = useState<string | null>(null);
  const allOverviewReqSeq = useRef(0);

  // --- Active View State (Individual Student Overview vs. Detail Views) ---
  const [activeView, setActiveView] = useState<ProgressSubView>('overview');

  // --- Student List & Searchable Selector State ---
  const [studentDirectory, setStudentDirectory] = useState<AuthorizedStudentListItem[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [studentsError, setStudentsError] = useState<string | null>(null);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    initialSelectedStudentId || '',
  );
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const selectorRef = useRef<HTMLDivElement | null>(null);

  // --- Preserved Date-Range Filter State ---
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('30d');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // --- Dashboard Overview Data State ---
  const [progressData, setProgressData] = useState<StudentProgressResponseDto | null>(null);
  const [analyticsData, setAnalyticsData] = useState<StudentAnalyticsResponseDto | null>(null);

  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const overviewReqSeq = useRef(0);

  // --- Assessment Details Modal State (shared with Attempts & Pronunciation views) ---
  const [selectedAttemptDetail, setSelectedAttemptDetail] =
    useState<PracticeAttemptDto | null>(null);

  // --- Printable Report Generator Mode ---
  const [reportViewConfig, setReportViewConfig] = useState<{
    open: boolean;
    reportType: ReportKind;
    classId: string | null;
    studentId: string | null;
  }>({
    open: false,
    reportType: 'class',
    classId: null,
    studentId: null,
  });

  // --- Teacher Learning Goals Editor Modal (Teacher.setLearningGoals) ---
  const [goalsModalOpen, setGoalsModalOpen] = useState(false);
  const [goalsLevel, setGoalsLevel] = useState<LearningLevel>('BEGINNER');
  const [goalsText, setGoalsText] = useState('');
  const [goalsDailyWords, setGoalsDailyWords] = useState('');
  const [savingGoals, setSavingGoals] = useState(false);
  const [goalsError, setGoalsError] = useState('');

  const openGoalsModal = () => {
    const levelRaw = (
      matchingWorkspaceStudent?.learningLevel ||
      progressData?.student.learningLevel ||
      'BEGINNER'
    ).toUpperCase();
    setGoalsLevel(
      levelRaw === 'INTERMEDIATE' || levelRaw === 'ADVANCED' ? levelRaw : 'BEGINNER',
    );
    setGoalsText(matchingWorkspaceStudent?.individualGoals || '');
    const dw =
      matchingWorkspaceStudent?.dailyGoalWords ??
      progressData?.student.learningGoals.dailyGoalWords ??
      0;
    setGoalsDailyWords(dw ? String(dw) : '');
    setGoalsError('');
    setGoalsModalOpen(true);
  };

  const handleSaveLearningGoals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setSavingGoals(true);
    setGoalsError('');
    try {
      await apiFetch(
        `/api/staff/students/${selectedStudentId}/learning-goals`,
        {
          method: 'PUT',
          body: JSON.stringify({
            learningLevel: goalsLevel,
            individualGoals: goalsText.trim(),
            dailyGoalWords: goalsDailyWords.trim()
              ? Number.parseInt(goalsDailyWords.trim(), 10)
              : 0,
          }),
        },
        token,
      );
      setGoalsModalOpen(false);
      setRefreshTrigger((n) => n + 1);
      await Promise.all([loadDashboardData(), onRefreshWorkspace?.()]);
    } catch (err) {
      setGoalsError(err instanceof Error ? err.message : 'Unable to save learning goals.');
    } finally {
      setSavingGoals(false);
    }
  };

  // Close student dropdown when clicking outside
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  // Load authorized students list
  const loadAuthorizedStudents = useCallback(async () => {
    setLoadingStudents(true);
    setStudentsError(null);
    try {
      const list = await fetchAuthorizedProgressStudents(token);
      setStudentDirectory(list);
      setSelectedStudentId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        if (initialSelectedStudentId && list.some((s) => s.id === initialSelectedStudentId)) {
          return initialSelectedStudentId;
        }
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setStudentsError(
        err instanceof Error ? err.message : 'Unable to load authorised students.',
      );
    } finally {
      setLoadingStudents(false);
    }
  }, [initialSelectedStudentId, token]);

  useEffect(() => {
    void loadAuthorizedStudents();
  }, [loadAuthorizedStudents]);

  // Validate custom date range
  const customRangeError = useMemo(() => {
    if (rangePreset !== 'custom') return null;
    if (customStartDate && customEndDate && customStartDate > customEndDate) {
      return 'Start date cannot be after end date.';
    }
    return null;
  }, [customEndDate, customStartDate, rangePreset]);

  const dateQuery = useMemo<DateRangeQuery>(
    () => ({
      range: rangePreset,
      startDate: rangePreset === 'custom' && customStartDate ? customStartDate : undefined,
      endDate: rangePreset === 'custom' && customEndDate ? customEndDate : undefined,
    }),
    [customEndDate, customStartDate, rangePreset],
  );

  // Load All Students & Classes Overview when at 'all' or 'class' scope
  const loadAllOverview = useCallback(async () => {
    if (dashboardScope === 'student' || customRangeError) return;
    const reqId = ++allOverviewReqSeq.current;
    setLoadingAllOverview(true);
    setAllOverviewError(null);
    try {
      const res = await fetchAllProgressOverview(dateQuery, token);
      if (reqId !== allOverviewReqSeq.current) return;
      setAllOverviewData(res);
    } catch (err) {
      if (reqId !== allOverviewReqSeq.current) return;
      setAllOverviewError(
        err instanceof Error ? err.message : 'Unable to load class and student progress.',
      );
    } finally {
      if (reqId === allOverviewReqSeq.current) {
        setLoadingAllOverview(false);
      }
    }
  }, [customRangeError, dashboardScope, dateQuery, token]);

  useEffect(() => {
    void loadAllOverview();
  }, [loadAllOverview]);

  // Load individual student progress summary and analytics (only when a student is selected)
  const loadDashboardData = useCallback(async () => {
    if (dashboardScope !== 'student' || !selectedStudentId || customRangeError) return;
    const reqId = ++overviewReqSeq.current;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const [prog, anl] = await Promise.all([
        fetchStudentProgress(selectedStudentId, dateQuery, token),
        fetchStudentAnalytics(selectedStudentId, dateQuery, token),
      ]);
      if (reqId !== overviewReqSeq.current) return;
      setProgressData(prog);
      setAnalyticsData(anl);
    } catch (err) {
      if (reqId !== overviewReqSeq.current) return;
      setOverviewError(
        err instanceof Error ? err.message : 'Unable to load student progress data.',
      );
    } finally {
      if (reqId === overviewReqSeq.current) {
        setLoadingOverview(false);
      }
    }
  }, [customRangeError, dashboardScope, dateQuery, selectedStudentId, token]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const handleManualRefresh = () => {
    setRefreshTrigger((n) => n + 1);
    if (dashboardScope === 'student') {
      void loadDashboardData();
    } else {
      void loadAllOverview();
    }
  };

  const navigateToView = (nextView: ProgressSubView) => {
    setActiveView(nextView);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const filteredStudentOptions = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return studentDirectory;
    return studentDirectory.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.classCode.toLowerCase().includes(q),
    );
  }, [studentDirectory, studentSearch]);

  const selectedDirectoryEntry = useMemo(
    () => studentDirectory.find((s) => s.id === selectedStudentId) ?? null,
    [selectedStudentId, studentDirectory],
  );

  const matchingWorkspaceStudent = useMemo(
    () => workspaceStudents.find((s) => s.id === selectedStudentId) ?? null,
    [selectedStudentId, workspaceStudents],
  );

  // --- Initial Loading / Error / No Authorised Students States ---
  if (loadingStudents) {
    return (
      <div
        role="status"
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-12 text-center shadow-sm flex flex-col items-center gap-3"
      >
        <RefreshCw className="w-7 h-7 text-primary animate-spin" aria-hidden="true" />
        <p className="font-headline font-bold text-lg text-on-surface">
          Loading authorised students...
        </p>
      </div>
    );
  }

  if (studentsError) {
    return (
      <div
        role="alert"
        className="bg-error-container/70 border border-outline-variant rounded-3xl p-8 flex flex-col items-start gap-4"
      >
        <div className="flex items-center gap-2 text-on-error-container font-headline font-bold text-lg">
          <AlertCircle className="w-6 h-6 shrink-0" aria-hidden="true" />
          <span>Unable to Load Student Progress</span>
        </div>
        <p className="font-body text-sm text-on-surface">{studentsError}</p>
        <button
          type="button"
          onClick={() => void loadAuthorizedStudents()}
          className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (studentDirectory.length === 0) {
    return (
      <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-12 text-center shadow-sm flex flex-col items-center gap-3">
        <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
          <GraduationCap className="w-7 h-7" aria-hidden="true" />
        </span>
        <h2 className="font-headline font-bold text-xl text-on-surface">
          No Assigned Students Yet
        </h2>
        <p className="font-body text-sm text-on-surface-variant max-w-md">
          Students assigned to your classes will appear here so you can monitor their learning
          progress and pronunciation performance.
        </p>
      </div>
    );
  }

  // --- Printable Report Generator View ---
  if (reportViewConfig.open) {
    return (
      <ReportGeneratorView
        token={token}
        students={studentDirectory}
        initialReportType={reportViewConfig.reportType}
        initialClassId={reportViewConfig.classId}
        initialStudentId={reportViewConfig.studentId || selectedStudentId}
        initialRangePreset={rangePreset}
        initialCustomStartDate={customStartDate}
        initialCustomEndDate={customEndDate}
        onBackToDashboard={() =>
          setReportViewConfig((prev) => ({ ...prev, open: false }))
        }
      />
    );
  }

  // --- Level 1 & Level 2: All Students & Progress by Class ---
  if (dashboardScope === 'all' || dashboardScope === 'class') {
    return (
      <AllStudentsAndClassesView
        overview={allOverviewData}
        loading={loadingAllOverview}
        error={allOverviewError}
        selectedClassId={dashboardScope === 'class' ? selectedClassId : null}
        rangePreset={rangePreset}
        customStartDate={customStartDate}
        customEndDate={customEndDate}
        customRangeError={customRangeError}
        onChangeRangePreset={setRangePreset}
        onChangeCustomStartDate={setCustomStartDate}
        onChangeCustomEndDate={setCustomEndDate}
        onClearCustomDates={() => {
          setCustomStartDate('');
          setCustomEndDate('');
        }}
        onRefresh={handleManualRefresh}
        onSelectClass={(classId) => {
          setSelectedClassId(classId);
          setDashboardScope('class');
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onBackToAllClasses={() => {
          setSelectedClassId(null);
          setDashboardScope('all');
        }}
        onSelectStudent={(stuId, clsId) => {
          setSelectedStudentId(stuId);
          setSelectedClassId(clsId);
          setActiveView('overview');
          setDashboardScope('student');
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onGenerateReport={({ reportType, classId }) => {
          setReportViewConfig({
            open: true,
            reportType,
            classId: classId ?? selectedClassId,
            studentId: selectedStudentId,
          });
          if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    );
  }

  const profile = progressData?.student;
  const summary = progressData?.summary;
  const completion = progressData?.activityCompletion;
  const rewardsDetail = progressData?.rewardsDetail;
  const activePeriodLabel =
    progressData?.dateRange.label ||
    DATE_RANGE_OPTIONS.find((o) => o.value === rangePreset)?.label ||
    'Selected Period';

  const displayStudentName =
    profile?.name || selectedDirectoryEntry?.name || 'Selected Student';

  // --- Render Dedicated Detail Views ---
  if (activeView !== 'overview') {
    const detailTitles: Record<Exclude<ProgressSubView, 'overview'>, string> = {
      'activities-attempts': 'Activities & Practice Attempts',
      pronunciation: 'Pronunciation Analysis',
      rewards: 'Rewards Details',
    };

    const detailTitle = detailTitles[activeView];

    return (
      <div className="flex flex-col gap-6">
        <ProgressDetailHeader
          title={detailTitle}
          studentName={displayStudentName}
          rangePreset={rangePreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customRangeError={customRangeError}
          isRefreshing={loadingOverview}
          onBack={() => navigateToView('overview')}
          onChangeRangePreset={(next) => setRangePreset(next)}
          onChangeCustomStartDate={setCustomStartDate}
          onChangeCustomEndDate={setCustomEndDate}
          onClearCustomDates={() => {
            setCustomStartDate('');
            setCustomEndDate('');
          }}
          onRefresh={handleManualRefresh}
        />

        {overviewError ? (
          <div
            role="alert"
            className="bg-error-container/70 border border-outline-variant rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-error shrink-0" aria-hidden="true" />
              <span className="font-body text-sm text-on-surface">{overviewError}</span>
            </div>
            <button
              type="button"
              onClick={handleManualRefresh}
              className="min-h-[40px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : null}

        {loadingOverview && !progressData ? (
          <div
            role="status"
            className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center shadow-sm text-sm text-on-surface-variant"
          >
            Loading {detailTitle.toLowerCase()}...
          </div>
        ) : null}

        {activeView === 'activities-attempts' && completion && summary ? (
          <ActivitiesAndAttemptsView
            studentId={selectedStudentId}
            studentName={displayStudentName}
            token={token}
            dateQuery={dateQuery}
            periodLabel={activePeriodLabel}
            completion={completion}
            practiceTime={summary.practiceTime}
            refreshTrigger={refreshTrigger}
          />
        ) : null}

        {activeView === 'pronunciation' && summary && analyticsData ? (
          <PronunciationAnalysisView
            studentId={selectedStudentId}
            token={token}
            dateQuery={dateQuery}
            periodLabel={activePeriodLabel}
            averageAccuracy={summary.averagePronunciationAccuracy}
            validAssessmentCount={summary.validAssessmentCount}
            analytics={analyticsData}
            refreshTrigger={refreshTrigger}
            onSelectAttempt={(att) => setSelectedAttemptDetail(att)}
          />
        ) : null}

        {activeView === 'rewards' && rewardsDetail ? (
          <RewardsDetailView
            studentId={selectedStudentId}
            token={token}
            rewardsDetail={rewardsDetail}
            periodLabel={activePeriodLabel}
            refreshTrigger={refreshTrigger}
          />
        ) : null}

        <AssessmentDetailModal
          attempt={selectedAttemptDetail}
          token={token}
          onClose={() => setSelectedAttemptDetail(null)}
        />
      </div>
    );
  }

  // --- Render Simplified Main Student Progress Overview ---
  const currentClassName =
    progressData?.student.assignedClass?.name ||
    selectedDirectoryEntry?.className ||
    '';
  const backLabel =
    selectedClassId && currentClassName
      ? `Back to ${currentClassName}`
      : 'Back to All Classes & Students';

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Student Selector + Compact Reporting-Period Filter Bar */}
      <section
        aria-label="Student selection and date filters"
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-5 shadow-sm flex flex-col gap-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-outline-variant/60">
          <button
            type="button"
            onClick={() => {
              setActiveView('overview');
              setDashboardScope(selectedClassId ? 'class' : 'all');
            }}
            className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{backLabel}</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          {/* Searchable Student Selector Combobox */}
          <div ref={selectorRef} className="flex-1 max-w-xl relative flex flex-col gap-1.5">
            <span className="font-body font-semibold text-xs uppercase tracking-wide text-on-surface-variant">
              Select Student
            </span>
            <button
              type="button"
              onClick={() => setSelectorOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={selectorOpen}
              className="w-full min-h-[48px] px-4 rounded-2xl border border-outline-variant bg-surface-container-low hover:border-primary flex items-center justify-between gap-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
            >
              {selectedDirectoryEntry ? (
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarImage
                    avatar={selectedDirectoryEntry.avatar}
                    alt={selectedDirectoryEntry.name}
                    sizeClass="w-8 h-8"
                  />
                  <div className="min-w-0">
                    <p className="font-headline font-bold text-sm text-on-surface truncate">
                      {selectedDirectoryEntry.name}
                    </p>
                    <p className="font-mono text-xs text-on-surface-variant truncate">
                      {selectedDirectoryEntry.studentId} · {selectedDirectoryEntry.className}
                    </p>
                  </div>
                </div>
              ) : (
                <span className="font-body text-sm text-on-surface-variant">
                  Choose a student...
                </span>
              )}
              <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" />
            </button>

            {selectorOpen ? (
              <div className="absolute left-0 right-0 top-full mt-2 z-30 bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-xl p-3 flex flex-col gap-2">
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search by name, Student ID, or class..."
                    aria-label="Search students by name, student ID, or class"
                    autoFocus
                    className="w-full min-h-[42px] pl-10 pr-9 rounded-xl border border-outline-variant text-sm focus:border-primary focus:outline-none"
                  />
                  {studentSearch ? (
                    <button
                      type="button"
                      onClick={() => setStudentSearch('')}
                      aria-label="Clear student search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-on-surface-variant hover:text-on-surface cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>

                <ul
                  role="listbox"
                  aria-label="Authorised students"
                  className="max-h-64 overflow-y-auto divide-y divide-outline-variant/50"
                >
                  {filteredStudentOptions.length === 0 ? (
                    <li className="py-4 px-3 text-center font-body text-sm text-on-surface-variant">
                      No matching students found.
                    </li>
                  ) : (
                    filteredStudentOptions.map((item) => {
                      const active = item.id === selectedStudentId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setSelectedStudentId(item.id);
                              setSelectorOpen(false);
                              setStudentSearch('');
                            }}
                            className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                              active
                                ? 'bg-primary-container text-on-primary-container'
                                : 'hover:bg-surface-container-low text-on-surface'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <AvatarImage
                                avatar={item.avatar}
                                alt={item.name}
                                sizeClass="w-8 h-8"
                              />
                              <div className="min-w-0">
                                <p className="font-headline font-bold text-sm truncate">
                                  {item.name}
                                </p>
                                <p className="font-mono text-xs opacity-80 truncate">
                                  {item.studentId} · {item.className}
                                </p>
                              </div>
                            </div>
                            {active ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            ) : null}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            ) : null}
          </div>

          {/* Generate Report & Refresh Buttons */}
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-end">
            <button
              type="button"
              onClick={() => {
                setReportViewConfig({
                  open: true,
                  reportType: 'individual',
                  classId: selectedDirectoryEntry?.classId ?? selectedClassId,
                  studentId: selectedStudentId,
                });
                if (typeof window !== 'undefined') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              disabled={Boolean(customRangeError)}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs hover:opacity-95 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Generate Report</span>
            </button>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={loadingOverview || Boolean(customRangeError)}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{loadingOverview ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Small Filter Bar for Reporting Period below Select Student */}
        <div className="pt-3 border-t border-outline-variant flex flex-wrap items-center justify-between gap-2.5">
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
                  onClick={() => setRangePreset(opt.value)}
                  className={`min-h-[34px] px-3 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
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

          <span className="font-body text-xs text-on-surface-variant">
            {studentDirectory.length}{' '}
            {studentDirectory.length === 1 ? 'authorised student' : 'authorised students'}
          </span>
        </div>

        {/* Custom Date Range Pickers */}
        {rangePreset === 'custom' ? (
          <div className="pt-2.5 border-t border-outline-variant flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                Start Date
              </span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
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
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
              />
            </label>
            {customStartDate || customEndDate ? (
              <button
                type="button"
                onClick={() => {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="min-h-[38px] px-4 rounded-full bg-surface-container-low text-on-surface-variant font-headline font-bold text-xs hover:text-on-surface cursor-pointer"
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

      {/* Error State */}
      {overviewError ? (
        <div
          role="alert"
          className="bg-error-container/70 border border-outline-variant rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-error shrink-0" aria-hidden="true" />
            <span className="font-body text-sm text-on-surface">{overviewError}</span>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="min-h-[38px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* 2. Compact Student Information Card (Part 1.4) */}
      {profile ? (
        <section
          aria-label="Student information"
          className="bg-surface-container-lowest border border-outline-variant rounded-3xl px-6 py-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-4 min-w-0">
            <AvatarImage
              avatar={profile.avatar}
              alt={profile.name}
              sizeClass="w-16 h-16"
              borderClass="border-4 border-primary-container"
            />
            <div className="min-w-0 flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-headline font-bold text-xl text-on-surface">
                  {profile.name}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant font-mono text-xs font-semibold text-on-surface">
                  {profile.studentId}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-on-surface-variant">
                <span>
                  <strong className="font-semibold text-on-surface">Class:</strong>{' '}
                  {profile.assignedClass
                    ? `${profile.assignedClass.name} (${profile.assignedClass.classCode})`
                    : 'Unassigned'}
                </span>
                <span>
                  <strong className="font-semibold text-on-surface">Level:</strong>{' '}
                  {profile.learningLevel || 'Not specified'}
                </span>
                <span>
                  <strong className="font-semibold text-on-surface">Teacher:</strong>{' '}
                  {profile.assignedTeacher ? profile.assignedTeacher.name : 'Not assigned'}
                </span>
              </div>
              {profile.learningGoals.planGoals.length > 0 ? (
                <p className="font-body text-xs text-on-surface-variant pt-1">
                  <strong className="font-semibold text-on-surface">Learning Goals:</strong>{' '}
                  {profile.learningGoals.planGoals.join(' · ')}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-center">
            {summary ? (
              <span className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-warning-container/80 text-on-warning-container font-headline font-bold text-xs tabular-nums">
                <Award className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                <span>
                  {summary.rewards.badges.length}{' '}
                  {summary.rewards.badges.length === 1 ? 'Badge' : 'Badges'}
                </span>
              </span>
            ) : null}

            <button
              type="button"
              onClick={openGoalsModal}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
            >
              <Target className="w-4 h-4" aria-hidden="true" />
              <span>Set Learning Goals</span>
            </button>

            {onViewStudentProfile && matchingWorkspaceStudent ? (
              <button
                type="button"
                onClick={() => onViewStudentProfile(matchingWorkspaceStudent)}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
              >
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                <span>Manage Student Profile</span>
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 3. Three Clickable Summary Cards (Combined Activities & Attempts, Pronunciation Accuracy, Rewards Earned) */}
      {summary ? (
        <section
          aria-label="Key progress summary cards"
          className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch"
        >
          {/* Card 1: Activities & Practice Attempts (with Completion Donut Chart) */}
          <button
            type="button"
            onClick={() => navigateToView('activities-attempts')}
            aria-label={`Activities & Attempts: ${summary.assignedActivities} assigned, ${summary.completedActivities} completed, ${summary.totalPracticeAttempts} attempts. Click to view details.`}
            className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-3xl p-6 shadow-sm hover:shadow-md text-left flex flex-col justify-between gap-4 transition-all focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
          >
            <div className="w-full flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-primary-container text-on-primary-container shrink-0">
                  <BookOpenCheck className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-headline font-bold text-base text-on-surface">
                    Activities &amp; Attempts
                  </h3>
                  <span className="font-body text-xs text-on-surface-variant tabular-nums">
                    {summary.totalPracticeAttempts}{' '}
                    {summary.totalPracticeAttempts === 1 ? 'Attempt' : 'Attempts'} ·{' '}
                    {summary.assignedActivities} Assigned
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-headline font-bold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
                <span>Details</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            <CompletionDonutChart
              totalAssigned={summary.assignedActivities}
              completed={summary.completedActivities}
              inProgress={summary.activitiesInProgress}
              notStarted={summary.activitiesNotStarted}
              completionRatePct={summary.completionRatePct}
            />
          </button>

          {/* Card 2: Pronunciation Accuracy (with Mini Trend Sparkline) */}
          <button
            type="button"
            onClick={() => navigateToView('pronunciation')}
            aria-label={`Pronunciation Accuracy: ${
              summary.averagePronunciationAccuracy !== null
                ? `${summary.averagePronunciationAccuracy}% from ${summary.validAssessmentCount} valid AI assessments`
                : 'No assessment data available'
            }. Click to open Pronunciation Analysis.`}
            className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-3xl p-6 shadow-sm hover:shadow-md text-left flex flex-col justify-between gap-4 transition-all focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
          >
            <div className="w-full flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-secondary-container text-on-secondary-container shrink-0">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-headline font-bold text-base text-on-surface">
                    Pronunciation Accuracy
                  </h3>
                  <span className="font-body text-xs text-on-surface-variant">
                    {summary.validAssessmentCount > 0
                      ? `${summary.validAssessmentCount} valid AI assessment${
                          summary.validAssessmentCount === 1 ? '' : 's'
                        }`
                      : 'No valid AI assessments yet'}
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-headline font-bold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
                <span>Analysis</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            <div className="w-full flex flex-col gap-2">
              {summary.averagePronunciationAccuracy !== null ? (
                <p className="font-headline font-extrabold text-3xl text-primary tabular-nums leading-none">
                  {summary.averagePronunciationAccuracy}%
                </p>
              ) : (
                <p className="font-headline font-bold text-sm text-on-surface-variant">
                  No assessment data available
                </p>
              )}
              <AccuracyMiniSparkline points={analyticsData?.accuracyTrend ?? []} />
            </div>
          </button>

          {/* Card 3: Rewards Earned (with Stars & Badges Milestone Graph) */}
          <button
            type="button"
            onClick={() => navigateToView('rewards')}
            aria-label={`Rewards Earned: ${summary.rewards.totalStars} stars and ${summary.rewards.badges.length} badges. Click to open Rewards Details.`}
            className="group bg-surface-container-lowest border border-outline-variant hover:border-primary rounded-3xl p-6 shadow-sm hover:shadow-md text-left flex flex-col justify-between gap-4 transition-all focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
          >
            <div className="w-full flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-warning-container text-warning shrink-0">
                  <Award className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-headline font-bold text-base text-on-surface">
                    Rewards Earned
                  </h3>
                  <span className="font-body text-xs text-on-surface-variant tabular-nums">
                    {summary.rewards.badges.length}{' '}
                    {summary.rewards.badges.length === 1 ? 'Badge' : 'Badges'} · +
                    {summary.rewards.periodStarsEarned} in period
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-headline font-bold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
                <span>Rewards</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            <div className="w-full flex flex-col gap-2.5">
              <p className="font-headline font-extrabold text-3xl text-on-surface tabular-nums leading-none">
                {summary.rewards.totalStars}{' '}
                <span className="font-semibold text-base text-on-surface-variant">
                  {summary.rewards.totalStars === 1 ? 'Star' : 'Stars'}
                </span>
              </p>
              <RewardsMilestoneChart
                totalStars={summary.rewards.totalStars}
                badges={summary.rewards.badges}
              />
            </div>
          </button>
        </section>
      ) : null}

      {goalsModalOpen && profile ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="set-goals-heading"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-lg w-full text-on-surface">
            <header className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 id="set-goals-heading" className="font-headline font-bold text-xl">
                  Set Learning Goals · {profile.name}
                </h2>
                <p className="font-body text-sm text-on-surface-variant">
                  Update this student&apos;s learning level and individual pronunciation goals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGoalsModalOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            {goalsError ? (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-error-container text-on-error-container text-sm">
                {goalsError}
              </div>
            ) : null}

            <form onSubmit={handleSaveLearningGoals} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-semibold">Learning Level</span>
                  <select
                    value={goalsLevel}
                    onChange={(e) => setGoalsLevel(e.target.value as LearningLevel)}
                    className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                  >
                    <option value="BEGINNER">Beginner</option>
                    <option value="INTERMEDIATE">Intermediate</option>
                    <option value="ADVANCED">Advanced</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-semibold">Daily Word Goal</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={goalsDailyWords}
                    onChange={(e) => setGoalsDailyWords(e.target.value)}
                    placeholder="e.g. 5"
                    className="min-h-[44px] px-4 rounded-xl border border-outline-variant"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Individual Learning Goals</span>
                <textarea
                  rows={4}
                  value={goalsText}
                  onChange={(e) => setGoalsText(e.target.value)}
                  placeholder="Enter one learning goal per line..."
                  className="p-3 rounded-xl border border-outline-variant"
                />
                <span className="text-xs text-on-surface-variant">
                  Displayed on the progress overview and included in generated PDF reports.
                </span>
              </label>

              <footer className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setGoalsModalOpen(false)}
                  className="min-h-[44px] px-5 rounded-full bg-surface-container-low font-headline font-bold text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGoals}
                  className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
                >
                  {savingGoals ? 'Saving...' : 'Save Goals'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
