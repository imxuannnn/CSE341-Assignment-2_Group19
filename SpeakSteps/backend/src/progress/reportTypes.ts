import type { AccuracyTrendPointDto, DateRangePreset } from './types.ts';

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

export interface ReportDateRangeDto {
  preset: DateRangePreset;
  startIso: string | null;
  endIso: string | null;
  label: string;
}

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

export interface ReportReferenceMediaItem {
  targetWord: string;
  phonemes: string[];
  referenceAudioUrl: string | null;
  activityType: string | null;
}

export interface ReportExistingPlanGoal {
  planId: string;
  title: string;
  goals: string;
  activityIds: string[];
  targetStudentIds: string[];
  targetClassIds: string[];
}

export interface ReportCapabilitiesDto {
  lessonPlansAvailable: boolean;
  lessonActivitiesAvailable: boolean;
}

export interface ReportSupplementalData {
  authorizedClasses: ReportClassOptionDto[];
  availableActivities: RecommendedActivityRefDto[];
  referenceMediaByWord: Record<string, ReportReferenceMediaItem>;
  existingPlanGoals: ReportExistingPlanGoal[];
  capabilities: ReportCapabilitiesDto;
}

// ============================================================
// CLASS LEARNING PROGRESS REPORT DTOs
// ============================================================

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

export interface ClassStrengthsAndImprovementsDto {
  strongPatterns: ClassStrengthPatternItemDto[];
  improvingPatterns: ClassImprovingPatternItemDto[];
  progressHighlights: string[];
  hasHistoricalComparisonData: boolean;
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

export interface ClassTeachingRecommendationsSectionDto {
  items: ClassTeachingRecommendationDto[];
  existingClassPlanGoals: string[];
  teacherRemarks: string;
  plannedActions: string;
}

export interface ClassProgressReportDto {
  reportType: 'class';
  generatedAt: string;
  institutionName: string;
  dateRange: ReportDateRangeDto;
  capabilities: ReportCapabilitiesDto;
  classSummary: ClassReportSummaryDto;
  pronunciationOverview: ClassSoundPatternSummaryDto[];
  strengthsAndImprovements: ClassStrengthsAndImprovementsDto;
  commonDifficulties: ClassDifficultyItemDto[];
  studentsRequiringAttention: ClassAttentionStudentRowDto[];
  teachingRecommendations: ClassTeachingRecommendationsSectionDto;
}

// ============================================================
// INDIVIDUAL STUDENT LEARNING PROGRESS REPORT DTOs
// ============================================================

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

export interface StudentSkillAnalysisSectionDto {
  patternGroups: StudentSoundSkillRowDto[];
  phonemeSkills: StudentSoundSkillRowDto[];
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

export interface StudentPositionAndContextSectionDto {
  wordPositions: PositionOrContextRowDto[];
  pronunciationContexts: PositionOrContextRowDto[];
}

export interface StudentImprovementTrendSectionDto {
  points: AccuracyTrendPointDto[];
  hasEnoughDataForComparison: boolean;
  earlierPeriodAverage: number | null;
  recentPeriodAverage: number | null;
  overallTrend: ReportTrendLabel;
  improvingPatterns: string[];
  consistentPatterns: string[];
  limitedImprovementAreas: string[];
  insufficientDataAreas: string[];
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

export interface StudentTeacherRemarksSectionDto {
  savedTeacherNotes: string;
  remarks: string;
}

export interface IndividualStudentReportDto {
  reportType: 'individual';
  generatedAt: string;
  institutionName: string;
  dateRange: ReportDateRangeDto;
  capabilities: ReportCapabilitiesDto;
  studentSummary: IndividualReportSummaryDto;
  skillAnalysis: StudentSkillAnalysisSectionDto;
  wordExamples: StudentWordExampleDto[];
  positionAndContext: StudentPositionAndContextSectionDto;
  improvementTrend: StudentImprovementTrendSectionDto;
  recommendedNextSteps: StudentNextStepRecommendationDto[];
  teacherRemarks: StudentTeacherRemarksSectionDto;
}
