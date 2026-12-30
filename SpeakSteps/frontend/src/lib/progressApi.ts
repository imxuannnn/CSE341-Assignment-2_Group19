import { apiFetch } from './api.ts';
import type { AvatarKey, StudentPreferences } from '../types.ts';

export type DateRangePreset = '7d' | '30d' | '3m' | 'all' | 'custom';

export type AttemptSubmissionStatus =
  | 'Pending Sync'
  | 'Recorded'
  | 'Submitted'
  | 'Failed';

export type AssessmentStatus =
  | 'Pending Assessment'
  | 'Assessed'
  | 'Inconclusive'
  | 'Failed'
  | 'Not Assessed';

export type ActivityCompletionStatus = 'Completed' | 'In Progress' | 'Not Started';

export type ImprovementLabel =
  | 'Improving'
  | 'Consistent'
  | 'Needs More Practice'
  | 'Not Yet Assessed';

export interface DateRangeQuery {
  range: DateRangePreset;
  startDate?: string;
  endDate?: string;
}

export interface WordAccuracyItem {
  word: string;
  accuracy: number | null;
  status?: string;
}

export interface PhonemeAccuracyItem {
  phoneme: string;
  accuracy: number | null;
}

export interface AuthorizedStudentListItem {
  id: string;
  studentId: string;
  name: string;
  avatar: AvatarKey;
  classId: string;
  className: string;
  classCode: string;
  teacherName: string | null;
  learningLevel: string | null;
}

export interface StudentProfileSummaryDto {
  id: string;
  studentId: string;
  name: string;
  avatar: AvatarKey;
  assignedClass: {
    id: string;
    name: string;
    classCode: string;
  } | null;
  assignedTeacher: {
    id: string;
    name: string;
    email: string;
  } | null;
  learningLevel: string | null;
  learningGoals: {
    dailyGoalWords: number | null;
    wordsCompletedToday: number;
    teacherNotes: string | null;
    planGoals: string[];
  };
  preferences: StudentPreferences;
  lastAccessedAt: string;
}

export interface LearningProgressSummaryDto {
  assignedActivities: number;
  completedActivities: number;
  activitiesInProgress: number;
  activitiesNotStarted: number;
  completionRatePct: number | null;
  totalPracticeAttempts: number;
  averagePronunciationAccuracy: number | null;
  validAssessmentCount: number;
  rewards: {
    totalStars: number;
    periodStarsEarned: number;
    badges: string[];
  };
  practiceTime: {
    available: boolean;
    totalSeconds: number | null;
  };
}

export interface ActivityProgressItemDto {
  activityId: string;
  title: string;
  category: string;
  activityType: string;
  difficultyLevel: string | null;
  targetWords: string[];
  targetWordsCount: number;
  completedTargetsCount: number | null;
  status: ActivityCompletionStatus;
  progressPct: number;
  attemptsInPeriod: number;
  totalAttempts: number;
  highestAccuracy: number | null;
  latestAccuracy: number | null;
  latestAssessmentStatus: AssessmentStatus | null;
  lastPracticedAt: string | null;
  completedAt: string | null;
}

export interface ActivityCompletionOverviewDto {
  totalAssigned: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  completionRatePct: number | null;
  activities: ActivityProgressItemDto[];
}

export interface AccuracyTrendPointDto {
  attemptId: string;
  sequence: number;
  attemptedAt: string;
  targetWord: string;
  activityName: string;
  accuracyScore: number;
}

export interface TargetWordPerformanceDto {
  targetWord: string;
  targetPhonemes: string[];
  totalAttempts: number;
  validAssessmentCount: number;
  latestAccuracy: number | null;
  averageAccuracy: number | null;
  assessmentStatus: AssessmentStatus;
  unsuccessfulCount: number;
  lastPracticedAt: string;
  indicator: ImprovementLabel;
}

export interface PhonemePerformanceDto {
  phoneme: string;
  totalAssessments: number;
  latestAccuracy: number | null;
  averageAccuracy: number | null;
  words: string[];
  lastPracticedAt: string;
  indicator: ImprovementLabel;
}

export interface EngagementStatisticsDto {
  totalPracticeAttempts: number;
  completedActivities: number;
  uniqueTargetWordsPractised: number;
  totalStarsEarned: number;
  periodStarsEarned: number;
  badgesEarnedCount: number;
  totalPracticeDurationSeconds: number | null;
  practiceDurationAvailable: boolean;
}

export interface ImprovementIndicatorItemDto {
  id: string;
  category: 'word' | 'activity';
  subject: string;
  label: ImprovementLabel;
  reason: string;
  metricText: string | null;
}

export interface PracticeAttemptDto {
  id: string;
  studentId: string;
  studentName: string;
  targetWord: string;
  targetPhonemes: string[];
  activityId: string;
  activityName: string;
  attemptedAt: string;
  attemptStatus: AttemptSubmissionStatus;
  assessmentStatus: AssessmentStatus;
  accuracyScore: number | null;
  feedback: string | null;
  encouragementTip: string | null;
  starsEarned: number;
  durationSeconds: number | null;
  audioUrl: string | null;
  aiProvider: string | null;
  wordLevelAccuracy: WordAccuracyItem[] | null;
  phonemeLevelAccuracy: PhonemeAccuracyItem[] | null;
}

export interface DateRangeEcho {
  preset: DateRangePreset;
  startIso: string | null;
  endIso: string | null;
  label: string;
}

export interface EarnedBadgeDto {
  name: string;
  description: string | null;
  earnedAt: string | null;
}

export interface RewardTransactionDto {
  id: string;
  source: 'reward_transaction' | 'practice_attempt';
  label: string;
  activityName: string | null;
  starsEarned: number;
  awardedAt: string;
}

export interface RewardsDetailDto {
  totalStars: number;
  periodStarsEarned: number;
  earnedBadges: EarnedBadgeDto[];
  transactions: RewardTransactionDto[];
}

export interface StudentProgressResponseDto {
  dateRange: DateRangeEcho;
  student: StudentProfileSummaryDto;
  summary: LearningProgressSummaryDto;
  activityCompletion: ActivityCompletionOverviewDto;
  rewardsDetail: RewardsDetailDto;
}

export interface PaginatedAttemptsResponseDto {
  dateRange: DateRangeEcho;
  items: PracticeAttemptDto[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
  viewAll: boolean;
}

export interface StudentAssessmentsResponseDto {
  dateRange: DateRangeEcho;
  studentId: string;
  studentName: string;
  validAssessmentCount: number;
  averageAccuracy: number | null;
  assessments: PracticeAttemptDto[];
}

export interface StudentAnalyticsResponseDto {
  dateRange: DateRangeEcho;
  accuracyTrend: AccuracyTrendPointDto[];
  targetWordPerformance: TargetWordPerformanceDto[];
  phonemePerformance: PhonemePerformanceDto[];
  activityCompletion: ActivityCompletionOverviewDto;
  engagementStats: EngagementStatisticsDto;
  improvementIndicators: ImprovementIndicatorItemDto[];
}

export interface StudentProgressRowDto {
  id: string;
  studentId: string;
  name: string;
  avatar: AvatarKey;
  classId: string;
  className: string;
  classCode: string;
  learningLevel: string | null;
  assignedActivities: number;
  completedActivities: number;
  completionRatePct: number | null;
  totalPracticeAttempts: number;
  averageAccuracy: number | null;
  validAssessmentCount: number;
  totalStars: number;
  badgesCount: number;
}

export interface ClassProgressSummaryDto {
  classId: string;
  classCode: string;
  name: string;
  teacherName: string | null;
  studentCount: number;
  completionRatePct: number | null;
  totalAttempts: number;
  averageAccuracy: number | null;
  validAssessmentCount: number;
}

export interface AllProgressOverviewResponseDto {
  dateRange: DateRangeEcho;
  overall: {
    totalStudents: number;
    totalClasses: number;
    completionRatePct: number | null;
    totalAttempts: number;
    averageAccuracy: number | null;
    validAssessmentCount: number;
    totalStars: number;
  };
  classes: ClassProgressSummaryDto[];
  students: StudentProgressRowDto[];
}

function buildDateParams(query: DateRangeQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set('range', query.range);
  if (query.range === 'custom') {
    if (query.startDate) params.set('startDate', query.startDate);
    if (query.endDate) params.set('endDate', query.endDate);
  }
  return params;
}

export async function fetchAuthorizedProgressStudents(
  token: string,
): Promise<AuthorizedStudentListItem[]> {
  const res = await apiFetch<{ students: AuthorizedStudentListItem[] }>(
    '/api/progress/students',
    {},
    token,
  );
  return res.students;
}

export async function fetchAllProgressOverview(
  dateQuery: DateRangeQuery,
  token: string,
): Promise<AllProgressOverviewResponseDto> {
  const qs = buildDateParams(dateQuery).toString();
  return apiFetch<AllProgressOverviewResponseDto>(
    `/api/progress/overview?${qs}`,
    {},
    token,
  );
}

export async function fetchStudentProgress(
  studentId: string,
  dateQuery: DateRangeQuery,
  token: string,
): Promise<StudentProgressResponseDto> {
  const qs = buildDateParams(dateQuery).toString();
  return apiFetch<StudentProgressResponseDto>(
    `/api/students/${encodeURIComponent(studentId)}/progress?${qs}`,
    {},
    token,
  );
}

export async function fetchStudentAnalytics(
  studentId: string,
  dateQuery: DateRangeQuery,
  token: string,
): Promise<StudentAnalyticsResponseDto> {
  const qs = buildDateParams(dateQuery).toString();
  return apiFetch<StudentAnalyticsResponseDto>(
    `/api/students/${encodeURIComponent(studentId)}/analytics?${qs}`,
    {},
    token,
  );
}

export interface FetchAttemptsOptions extends DateRangeQuery {
  search?: string;
  status?: string;
  sort?: 'newest' | 'oldest';
  page?: number;
  pageSize?: number;
  viewAll?: boolean;
}

export async function fetchStudentAttempts(
  studentId: string,
  options: FetchAttemptsOptions,
  token: string,
): Promise<PaginatedAttemptsResponseDto> {
  const params = buildDateParams(options);
  if (options.search && options.search.trim()) {
    params.set('search', options.search.trim());
  }
  if (options.status && options.status !== 'all') {
    params.set('status', options.status);
  }
  if (options.sort) {
    params.set('sort', options.sort);
  }
  if (options.viewAll) {
    params.set('viewAll', 'true');
  } else {
    params.set('page', String(options.page ?? 1));
    params.set('pageSize', String(options.pageSize ?? 8));
  }

  return apiFetch<PaginatedAttemptsResponseDto>(
    `/api/students/${encodeURIComponent(studentId)}/attempts?${params.toString()}`,
    {},
    token,
  );
}

export async function fetchStudentAssessments(
  studentId: string,
  dateQuery: DateRangeQuery,
  token: string,
  attemptId?: string,
): Promise<StudentAssessmentsResponseDto> {
  const params = buildDateParams(dateQuery);
  if (attemptId) {
    params.set('attemptId', attemptId);
  }
  return apiFetch<StudentAssessmentsResponseDto>(
    `/api/students/${encodeURIComponent(studentId)}/assessments?${params.toString()}`,
    {},
    token,
  );
}

export function formatDurationSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return 'Not recorded';
  }
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.round(totalSeconds % 60);

  if (hrs > 0) {
    return `${hrs}h ${mins}m`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
  });
}

// ============================================================
// REPORT GENERATION & PDF EXPORT DTOs + API HELPERS
// ============================================================

export type ReportPronunciationStatus =
  | 'Consistent'
  | 'Practising'
  | 'Needs Focus'
  | 'Not Yet Assessed';

export type ReportTrendLabel =
  | 'Improving'
  | 'Steady'
  | 'Needs Review'
  | 'Not Enough Assessment Data';

export interface ReportClassOptionDto {
  classId: string;
  classCode: string;
  name: string;
  teacherName: string | null;
  studentCount: number;
}

export interface RecommendedActivityRefDto {
  id: string;
  title: string;
  source: 'lesson_activity' | 'learning_activity';
  activityType: string;
  category: string;
  targetWords: string[];
  targetPhonemes: string[];
}

export interface ReportCapabilitiesDto {
  lessonPlansAvailable: boolean;
  lessonActivitiesAvailable: boolean;
}

export interface ClassReportSummaryDto {
  classId: string;
  classCode: string;
  className: string;
  teacherName: string;
  reportingPeriodLabel: string;
  totalStudents: number;
  studentsWithRecordedPractice: number;
  studentsWithValidAssessments: number;
  totalPracticeAttempts: number;
  validAssessmentCount: number;
  unassessedOrInconclusiveAttempts: number;
  averagePronunciationAccuracy: number | null;
  assignedActivitiesTotal: number;
  completedActivitiesTotal: number;
  activityCompletionAvailable: boolean;
  completionRatePct: number | null;
  practiceDurationSeconds: number | null;
  practiceDurationAvailable: boolean;
}

export interface ClassSoundPatternSummaryDto {
  patternKey: string;
  patternLabel: string;
  description: string;
  consistentCount: number;
  practisingCount: number;
  needsFocusCount: number;
  notYetAssessedCount: number;
  totalStudents: number;
  classAverageAccuracy: number | null;
  sampleTargetWords: string[];
}

export interface ClassStrengthPatternItemDto {
  subject: string;
  averageAccuracy: number;
  studentCount: number;
  sampleWords: string[];
}

export interface ClassImprovingPatternItemDto {
  subject: string;
  averageGainPct: number;
  earlierAverage: number;
  recentAverage: number;
  studentCount: number;
}

export interface ClassDifficultyItemDto {
  soundOrPattern: string;
  affectedStudentCount: number;
  averageAccuracy: number;
  targetWords: string[];
  difficultyNote: string;
}

export interface ClassAttentionStudentRowDto {
  studentUuid: string;
  studentCode: string;
  studentName: string;
  areaRequiringAttention: string;
  currentStatus: ReportPronunciationStatus;
  suggestedFocus: string;
  practiceContextNote: string | null;
}

export interface ClassTeachingRecommendationDto {
  id: string;
  priorityArea: string;
  recommendation: string;
  rationale: string;
  suggestedTargetWords: string[];
  recommendedActivity: RecommendedActivityRefDto | null;
  suggestedObjective: string;
}

export interface ClassProgressReportDto {
  reportType: 'class';
  generatedAt: string;
  institutionName: string;
  dateRange: DateRangeEcho;
  capabilities: ReportCapabilitiesDto;
  classSummary: ClassReportSummaryDto;
  pronunciationOverview: ClassSoundPatternSummaryDto[];
  strengthsAndImprovements: {
    strongPatterns: ClassStrengthPatternItemDto[];
    improvingPatterns: ClassImprovingPatternItemDto[];
    progressHighlights: string[];
    hasHistoricalComparisonData: boolean;
  };
  commonDifficulties: ClassDifficultyItemDto[];
  studentsRequiringAttention: ClassAttentionStudentRowDto[];
  teachingRecommendations: {
    items: ClassTeachingRecommendationDto[];
    existingClassPlanGoals: string[];
    teacherRemarks: string;
    plannedActions: string;
  };
}

export interface IndividualReportSummaryDto {
  studentUuid: string;
  studentCode: string;
  studentName: string;
  classId: string;
  className: string;
  classCode: string;
  teacherName: string | null;
  learningLevel: string | null;
  reportingPeriodLabel: string;
  totalPracticeAttempts: number;
  validAssessmentCount: number;
  unassessedOrInconclusiveAttempts: number;
  assignedActivities: number;
  completedActivities: number;
  activitiesInProgress: number;
  completionRatePct: number | null;
  activePracticeDays: number;
  practiceDurationSeconds: number | null;
  practiceDurationAvailable: boolean;
  overallAccuracy: number | null;
  overallStatus: ReportPronunciationStatus;
  developmentSummary: string;
  existingLearningGoals: string[];
}

export interface StudentSoundSkillRowDto {
  soundOrPattern: string;
  categoryLabel: string;
  currentStatus: ReportPronunciationStatus;
  currentAccuracy: number | null;
  previousAccuracy: number | null;
  trend: ReportTrendLabel;
  validAssessmentCount: number;
  unassessedAttemptCount: number;
  targetWords: string[];
}

export interface StudentWordExampleDto {
  targetWord: string;
  targetSoundOrPhoneme: string;
  status: ReportPronunciationStatus;
  latestAccuracy: number | null;
  bestAccuracy: number | null;
  totalAttempts: number;
  validAssessmentCount: number;
  observation: string;
  referenceAudioUrl: string | null;
  studentAudioUrl: string | null;
  recordedAttemptId: string | null;
}

export interface PositionOrContextRowDto {
  label: string;
  status: ReportPronunciationStatus;
  averageAccuracy: number | null;
  validAssessmentCount: number;
  recordedAttemptCount: number;
  exampleTargets: string[];
}

export interface StudentNextStepRecommendationDto {
  id: string;
  prioritySoundOrPattern: string;
  reason: string;
  suggestedTargetWords: string[];
  recommendedActivity: RecommendedActivityRefDto | null;
  suggestedLearningObjective: string;
  expectedProgressIndicator: string;
}

export interface IndividualStudentReportDto {
  reportType: 'individual';
  generatedAt: string;
  institutionName: string;
  dateRange: DateRangeEcho;
  capabilities: ReportCapabilitiesDto;
  studentSummary: IndividualReportSummaryDto;
  skillAnalysis: {
    patternGroups: StudentSoundSkillRowDto[];
    phonemeSkills: StudentSoundSkillRowDto[];
  };
  wordExamples: StudentWordExampleDto[];
  positionAndContext: {
    wordPositions: PositionOrContextRowDto[];
    pronunciationContexts: PositionOrContextRowDto[];
  };
  improvementTrend: {
    points: AccuracyTrendPointDto[];
    hasEnoughDataForComparison: boolean;
    earlierPeriodAverage: number | null;
    recentPeriodAverage: number | null;
    overallTrend: ReportTrendLabel;
    improvingPatterns: string[];
    consistentPatterns: string[];
    limitedImprovementAreas: string[];
    insufficientDataAreas: string[];
  };
  recommendedNextSteps: StudentNextStepRecommendationDto[];
  teacherRemarks: {
    savedTeacherNotes: string;
    remarks: string;
  };
}

export async function fetchAuthorizedReportClasses(
  token: string,
): Promise<{ classes: ReportClassOptionDto[]; capabilities: ReportCapabilitiesDto }> {
  return apiFetch<{ classes: ReportClassOptionDto[]; capabilities: ReportCapabilitiesDto }>(
    '/api/progress/reports/classes',
    {},
    token,
  );
}

export async function fetchClassProgressReport(
  classId: string,
  dateQuery: DateRangeQuery,
  token: string,
): Promise<ClassProgressReportDto> {
  const qs = buildDateParams(dateQuery).toString();
  return apiFetch<ClassProgressReportDto>(
    `/api/progress/reports/class/${encodeURIComponent(classId)}?${qs}`,
    {},
    token,
  );
}

export async function fetchIndividualStudentReport(
  studentId: string,
  dateQuery: DateRangeQuery,
  token: string,
): Promise<IndividualStudentReportDto> {
  const qs = buildDateParams(dateQuery).toString();
  return apiFetch<IndividualStudentReportDto>(
    `/api/progress/reports/student/${encodeURIComponent(studentId)}?${qs}`,
    {},
    token,
  );
}

function extractDownloadFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(contentDisposition);
  return match?.[1]?.trim() || fallback;
}

async function postReportPdfDownload(
  url: string,
  body: Record<string, unknown>,
  fallbackFilename: string,
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errData?.error || `PDF export failed (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  const filename = extractDownloadFilename(
    res.headers.get('content-disposition'),
    fallbackFilename,
  );
  return { blob, filename };
}

export async function downloadClassProgressReportPdf(
  classId: string,
  params: DateRangeQuery & { teacherRemarks?: string; plannedActions?: string },
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  return postReportPdfDownload(
    `/api/progress/reports/class/${encodeURIComponent(classId)}/pdf`,
    {
      range: params.range,
      startDate: params.startDate,
      endDate: params.endDate,
      teacherRemarks: params.teacherRemarks ?? '',
      plannedActions: params.plannedActions ?? '',
    },
    `speaksteps-class-report-${classId}.pdf`,
    token,
  );
}

export async function downloadIndividualStudentReportPdf(
  studentId: string,
  params: DateRangeQuery & { teacherRemarks?: string },
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  return postReportPdfDownload(
    `/api/progress/reports/student/${encodeURIComponent(studentId)}/pdf`,
    {
      range: params.range,
      startDate: params.startDate,
      endDate: params.endDate,
      teacherRemarks: params.teacherRemarks ?? '',
    },
    `speaksteps-student-report-${studentId}.pdf`,
    token,
  );
}

export async function saveStudentTeacherRemarks(
  studentUuid: string,
  teacherNotes: string,
  token: string,
): Promise<void> {
  await apiFetch<unknown>(
    `/api/staff/students/${encodeURIComponent(studentUuid)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ teacherNotes }),
    },
    token,
  );
}
