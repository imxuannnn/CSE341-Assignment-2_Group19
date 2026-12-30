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
