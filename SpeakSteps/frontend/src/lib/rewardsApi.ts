import { apiFetch } from './api.ts';

export type BadgeCategoryKey =
  | 'first_steps'
  | 'practice_consistency'
  | 'pronunciation_exploration'
  | 'learning_activities'
  | 'special';

export type BadgeLevel = 'One-time' | 'Bronze' | 'Silver' | 'Gold';
export type StreakLevel = 'None' | 'Bronze' | 'Silver' | 'Gold';

export interface BadgeEvaluationItem {
  key: string;
  name: string;
  category: BadgeCategoryKey;
  categoryLabel: string;
  note?: string;
  currentValue: number;
  highestEarnedLevel: BadgeLevel | null;
  nextTargetLevel: BadgeLevel | null;
  nextTargetValue: number | null;
  levels: Array<{
    level: BadgeLevel;
    target: number;
    conditionText: string;
    earned: boolean;
    earnedAt: string | null;
  }>;
}

export interface WeekDayStatus {
  dayLabel: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  dateKey: string;
  practiced: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface StreakLevelSpec {
  level: Exclude<StreakLevel, 'None'>;
  title: string;
  weeksRequired: number;
  description: string;
}

export interface WeeklyStreakOverviewDto {
  weeklyGoalDays: number;
  isPausedForHoliday: boolean;
  currentStreakWeeks: number;
  longestStreakWeeks: number;
  streakLevel: StreakLevel;
  currentWeekDaysPracticed: number;
  currentWeekGoalMet: boolean;
  currentWeekKey: string;
  currentWeekCalendar: WeekDayStatus[];
  comebackDetected: boolean;
  streakLevels: StreakLevelSpec[];
}

export interface StudentWordGoalDto {
  id: string;
  targetWord: string;
  targetAccuracy: number;
  achieved: boolean;
  achievedAt: string | null;
}

export interface NewlyUnlockedBadge {
  badgeKey: string;
  badgeName: string;
  level: BadgeLevel;
  metricNote: string;
}

export interface StudentRewardsOverviewDto {
  studentId: string;
  studentName: string;
  totalStars: number;
  earnedBadgesCount: number;
  streak: WeeklyStreakOverviewDto;
  badgeCatalogue: BadgeEvaluationItem[];
  newlyUnlockedBadges: NewlyUnlockedBadge[];
  wordGoals: StudentWordGoalDto[];
}

export async function fetchStaffStudentRewards(
  studentId: string,
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>(
    `/api/students/${encodeURIComponent(studentId)}/rewards`,
    {},
    token,
  );
}

export async function updateStudentStreakSettings(
  studentId: string,
  payload: { weeklyGoalDays?: number; isPausedForHoliday?: boolean },
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>(
    `/api/students/${encodeURIComponent(studentId)}/streak-settings`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function saveStudentWordGoal(
  studentId: string,
  payload: { targetWord: string; targetAccuracy: number },
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>(
    `/api/students/${encodeURIComponent(studentId)}/word-goals`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function deleteStudentWordGoal(
  studentId: string,
  goalId: string,
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>(
    `/api/students/${encodeURIComponent(studentId)}/word-goals/${encodeURIComponent(goalId)}`,
    { method: 'DELETE' },
    token,
  );
}

export async function recordStudentGoalAchievement(
  studentId: string,
  payload: { kind: 'LEARNING_GOAL_ACHIEVED' | 'LEARNING_PLAN_COMPLETED'; label?: string },
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>(
    `/api/students/${encodeURIComponent(studentId)}/learning-goals/achieve`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function fetchMyStudentRewards(
  token: string,
): Promise<StudentRewardsOverviewDto> {
  return apiFetch<StudentRewardsOverviewDto>('/api/student/rewards', {}, token);
}
