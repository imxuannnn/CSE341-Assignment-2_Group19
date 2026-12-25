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

export interface DateRangeFilter {
  preset: DateRangePreset;
  startDate: Date | null;
  endDate: Date | null;
  startIso: string | null;
  endIso: string | null;
  label: string;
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

/** Normalized raw records loaded from the database across integrated modules. */
export interface RawStudentRecord {
  id: string;
  studentId: string;
  name: string;
  avatar: AvatarKey;
  classId: string;
  stars: number;
  badges: string[];
  dailyGoalWords: number;
  wordsCompletedToday: number;
  teacherNotes: string;
  learningLevel: string | null;
  learningGoals: string[];
  lastAccessedAt: Date;
  preferences: StudentPreferences;
}

export interface RawClassRecord {
  id: string;
  classCode: string;
  name: string;
  teacherId: string;
}

export interface RawTeacherRecord {
  id: string;
  name: string;
  email: string;
  assignedClassIds: string[];
}

export interface RawAssignedActivity {
  id: string;
  title: string;
  category: string;
  activityType: string;
  difficultyLevel: string | null;
  targetWords: Array<{
    word: string;
    phonemes: string[];
  }>;
  createdAt: Date;
}

export interface RawActivityProgressRecord {
  activityId: string;
  status: ActivityCompletionStatus;
  completedTargetsCount: number | null;
  progressPct: number | null;
  completedAt: Date | null;
  updatedAt: Date | null;
}

export interface RawAttemptRecord {
  id: string;
  studentId: string;
  activityId: string;
  activityName: string | null;
  targetWord: string;
  targetPhonemes: string[];
  attemptedAt: Date;
  attemptStatus: AttemptSubmissionStatus;
  assessmentStatus: AssessmentStatus;
  /** Strictly genuine AI pronunciation score (0-100). Null for legacy text-match or non-Assessed attempts. */
  accuracyScore: number | null;
  wordLevelAccuracy: WordAccuracyItem[] | null;
  phonemeLevelAccuracy: PhonemeAccuracyItem[] | null;
  feedback: string | null;
  encouragementTip: string | null;
  aiProvider: string | null;
  audioUrl: string | null;
  durationSeconds: number | null;
  starsEarned: number;
  isSynced: boolean;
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

export interface RawRewardTransaction {
  id: string;
  label: string;
  starsEarned: number;
  awardedAt: Date;
}

export interface RawRewardSummary {
  totalStars: number;
  badges: string[];
  badgeEarnedDates?: Record<string, Date | null>;
  /** Explicit reward transaction stars inside a filtered date window, if a reward_transactions table exists. */
  transactionsInRangeStars?: number | null;
  transactionsCount?: number | null;
  explicitTransactions?: RawRewardTransaction[];
}

// ---------- API Response DTOs ----------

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

export interface StudentProgressResponseDto {
  dateRange: {
    preset: DateRangePreset;
    startIso: string | null;
    endIso: string | null;
    label: string;
  };
  student: StudentProfileSummaryDto;
  summary: LearningProgressSummaryDto;
  activityCompletion: ActivityCompletionOverviewDto;
  rewardsDetail: RewardsDetailDto;
}

export interface PaginatedAttemptsResponseDto {
  dateRange: {
    preset: DateRangePreset;
    startIso: string | null;
    endIso: string | null;
    label: string;
  };
  items: PracticeAttemptDto[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
  viewAll: boolean;
}

export interface StudentAssessmentsResponseDto {
  dateRange: {
    preset: DateRangePreset;
    startIso: string | null;
    endIso: string | null;
    label: string;
  };
  studentId: string;
  studentName: string;
  validAssessmentCount: number;
  averageAccuracy: number | null;
  assessments: PracticeAttemptDto[];
}

export interface StudentAnalyticsResponseDto {
  dateRange: {
    preset: DateRangePreset;
    startIso: string | null;
    endIso: string | null;
    label: string;
  };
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
  dateRange: {
    preset: DateRangePreset;
    startIso: string | null;
    endIso: string | null;
    label: string;
  };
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
