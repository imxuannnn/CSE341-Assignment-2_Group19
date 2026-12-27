import {
  BADGE_CATALOGUE,
  type BadgeDefinition,
  type BadgeLevel,
  type StreakLevel,
} from './catalogue.ts';

export interface BadgeMetricSnapshot {
  completedActivitiesCount: number;
  validSubmittedAttemptsCount: number;
  distinctReferenceAudioActivities: number;
  learningSessionsCount: number;
  validPracticeAttemptsCount: number;
  distinctPracticeDays: number;
  retriedTargetWordsAfterFeedback: number;
  achievedLearningGoalsCount: number;
  distinctPractisedWords: number;
  distinctCompletedWords: number;
  distinctPractisedPhonemes: number;
  achievedWordPronunciationGoals: number;
  completedLearningPlansCount: number;
  distinctCompletedCategories: number;
  comebackDetected: boolean;
}

export interface ExistingBadgeAward {
  badgeKey: string;
  level: BadgeLevel;
  earnedAt: Date;
  metricNote?: string;
}

export interface NewlyUnlockedBadge {
  badgeKey: string;
  badgeName: string;
  level: BadgeLevel;
  metricNote: string;
}

export interface BadgeEvaluationItem {
  key: string;
  name: string;
  category: BadgeDefinition['category'];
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

export interface WeeklyStreakEvaluation {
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
}

export function getUtcDayKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the UTC Monday (00:00:00.000Z) date key (YYYY-MM-DD) for the Monday-to-Sunday week
 * containing `date`.
 */
export function getMondayWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d;
}

export function getMondayWeekKey(date: Date): string {
  return getUtcDayKey(getMondayWeekStart(date));
}

function addDaysUtc(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

export function computeStreakLevel(weeks: number): StreakLevel {
  if (weeks >= 8) return 'Gold';
  if (weeks >= 4) return 'Silver';
  if (weeks >= 1) return 'Bronze';
  return 'None';
}

const WEEKDAY_LABELS: Array<'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'> = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

/**
 * Evaluates weekly practice streak strictly following Section 2.1 rules:
 * - Week definition: Monday to Sunday.
 * - Multiple attempts on the same day count as 1 practice day.
 * - A week in progress is NEVER considered missed.
 * - Holiday-paused weeks neither break nor increment the streak.
 * - Longest streak is permanently retained even if current streak resets.
 * - Comeback Star triggers when returning to practise after missing a scheduled non-holiday week.
 */
export function evaluateWeeklyStreak(params: {
  validAttemptDates: ReadonlyArray<Date>;
  weeklyGoalDays: number;
  isPausedForHoliday: boolean;
  pausedWeekKeys: ReadonlyArray<string>;
  previousLongestStreakWeeks: number;
  now?: Date;
}): WeeklyStreakEvaluation {
  const now = params.now ?? new Date();
  const goal = Math.min(5, Math.max(1, Math.round(params.weeklyGoalDays || 2)));
  const pausedSet = new Set(params.pausedWeekKeys);
  const currentWeekStart = getMondayWeekStart(now);
  const currentWeekKey = getUtcDayKey(currentWeekStart);
  const todayKey = getUtcDayKey(now);

  if (params.isPausedForHoliday) {
    pausedSet.add(currentWeekKey);
  }

  // Group distinct practice days per Monday-Sunday week
  const daysByWeek = new Map<string, Set<string>>();
  for (const dt of params.validAttemptDates) {
    const wk = getMondayWeekKey(dt);
    const dk = getUtcDayKey(dt);
    let set = daysByWeek.get(wk);
    if (!set) {
      set = new Set<string>();
      daysByWeek.set(wk, set);
    }
    set.add(dk);
  }

  const currentWeekDays = daysByWeek.get(currentWeekKey) ?? new Set<string>();
  const currentWeekDaysPracticed = currentWeekDays.size;
  const currentWeekGoalMet = currentWeekDaysPracticed >= goal;

  const currentWeekCalendar: WeekDayStatus[] = WEEKDAY_LABELS.map((dayLabel, idx) => {
    const dayDate = addDaysUtc(currentWeekStart, idx);
    const dateKey = getUtcDayKey(dayDate);
    return {
      dayLabel,
      dateKey,
      practiced: currentWeekDays.has(dateKey),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    };
  });

  if (daysByWeek.size === 0) {
    return {
      weeklyGoalDays: goal,
      isPausedForHoliday: params.isPausedForHoliday,
      currentStreakWeeks: 0,
      longestStreakWeeks: Math.max(0, params.previousLongestStreakWeeks),
      streakLevel: computeStreakLevel(0),
      currentWeekDaysPracticed: 0,
      currentWeekGoalMet: false,
      currentWeekKey,
      currentWeekCalendar,
      comebackDetected: false,
    };
  }

  // Find earliest week in history to bound the chronological scan
  const allWeekKeys = Array.from(daysByWeek.keys()).sort();
  const earliestWeekKey = allWeekKeys[0]!;
  const earliestWeekStart = new Date(`${earliestWeekKey}T00:00:00.000Z`);

  // Walk chronologically week-by-week from earliestWeekStart up to currentWeekStart
  let runningStreak = 0;
  let maxHistoricalStreak = 0;
  let hadScheduledMissedWeek = false;
  let comebackDetected = false;

  let cursor = new Date(earliestWeekStart.getTime());
  while (cursor.getTime() <= currentWeekStart.getTime()) {
    const wk = getUtcDayKey(cursor);
    const isCurrentWeek = wk === currentWeekKey;
    const isHoliday = pausedSet.has(wk);
    const practicedDaysCount = (daysByWeek.get(wk) ?? new Set()).size;
    const goalMet = practicedDaysCount >= goal;

    if (isCurrentWeek) {
      // Current week in progress: if goal met, increment streak; if not yet met, do NOT reset!
      if (goalMet && !isHoliday) {
        runningStreak += 1;
        if (runningStreak > maxHistoricalStreak) {
          maxHistoricalStreak = runningStreak;
        }
      }
      if (hadScheduledMissedWeek && practicedDaysCount > 0) {
        comebackDetected = true;
      }
    } else if (isHoliday) {
      // Holiday week: neither breaks nor increments streak
      if (hadScheduledMissedWeek && practicedDaysCount > 0) {
        comebackDetected = true;
      }
    } else if (goalMet) {
      runningStreak += 1;
      if (runningStreak > maxHistoricalStreak) {
        maxHistoricalStreak = runningStreak;
      }
      if (hadScheduledMissedWeek) {
        comebackDetected = true;
      }
    } else {
      // Completed scheduled week where weekly goal was NOT met -> streak resets
      if (practicedDaysCount > 0 && hadScheduledMissedWeek) {
        comebackDetected = true;
      }
      runningStreak = 0;
      hadScheduledMissedWeek = true;
    }

    cursor = addDaysUtc(cursor, 7);
  }

  const longestStreakWeeks = Math.max(
    params.previousLongestStreakWeeks,
    maxHistoricalStreak,
    runningStreak,
  );

  return {
    weeklyGoalDays: goal,
    isPausedForHoliday: params.isPausedForHoliday,
    currentStreakWeeks: runningStreak,
    longestStreakWeeks,
    streakLevel: computeStreakLevel(runningStreak),
    currentWeekDaysPracticed,
    currentWeekGoalMet,
    currentWeekKey,
    currentWeekCalendar,
    comebackDetected,
  };
}

function getMetricForBadge(badgeKey: string, metrics: BadgeMetricSnapshot): number {
  switch (badgeKey) {
    case 'first_word':
      return metrics.completedActivitiesCount;
    case 'brave_speaker':
      return metrics.validSubmittedAttemptsCount;
    case 'star_listener':
      return metrics.distinctReferenceAudioActivities;
    case 'happy_learner':
      return metrics.learningSessionsCount;
    case 'practice_hero':
      return metrics.validPracticeAttemptsCount;
    case 'steady_steps':
      return metrics.distinctPracticeDays;
    case 'never_give_up':
      return metrics.retriedTargetWordsAfterFeedback;
    case 'goal_getter':
      return metrics.achievedLearningGoalsCount;
    case 'sound_detective':
      return metrics.distinctPractisedWords;
    case 'word_collector':
      return metrics.distinctCompletedWords;
    case 'sound_explorer':
      return metrics.distinctPractisedPhonemes;
    case 'voice_champion':
      return metrics.achievedWordPronunciationGoals;
    case 'activity_finisher':
      return metrics.completedActivitiesCount;
    case 'learning_champion':
      return metrics.completedLearningPlansCount;
    case 'learning_explorer':
      return metrics.distinctCompletedCategories;
    case 'comeback_star':
      return metrics.comebackDetected ? 1 : 0;
    default:
      return 0;
  }
}

const LEVEL_ORDER: Record<BadgeLevel, number> = {
  'One-time': 0,
  Bronze: 1,
  Silver: 2,
  Gold: 3,
};

/**
 * Evaluates all 17 badges against real metrics and existing awards:
 * - Never duplicates an already-earned (badgeKey, level)
 * - Enforces progressive unlocking: Bronze -> Silver -> Gold
 * - Never removes previously earned badges
 * - Unlocks Superstar when 10 different badge achievements have been collected
 */
export function evaluateBadges(params: {
  metrics: BadgeMetricSnapshot;
  existingAwards: ReadonlyArray<ExistingBadgeAward>;
  now?: Date;
}): {
  newlyUnlocked: NewlyUnlockedBadge[];
  catalogueStatus: BadgeEvaluationItem[];
  earnedBadgesCount: number;
} {
  const now = params.now ?? new Date();
  const awardMap = new Map<string, ExistingBadgeAward>();

  for (const aw of params.existingAwards) {
    awardMap.set(`${aw.badgeKey}::${aw.level}`, aw);
  }

  const newlyUnlocked: NewlyUnlockedBadge[] = [];

  // Pass 1: Evaluate all badges except 'superstar'
  for (const badge of BADGE_CATALOGUE) {
    if (badge.key === 'superstar') continue;
    const currentVal = getMetricForBadge(badge.key, params.metrics);

    // Sort levels progressively: One-time, or Bronze -> Silver -> Gold
    const orderedLevels = badge.levels
      .slice()
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

    let previousLevelSatisfied = true;
    for (const lvlSpec of orderedLevels) {
      const k = `${badge.key}::${lvlSpec.level}`;
      const alreadyEarned = awardMap.has(k);

      if (alreadyEarned) {
        previousLevelSatisfied = true;
        continue;
      }

      if (previousLevelSatisfied && currentVal >= lvlSpec.target) {
        const newAward: ExistingBadgeAward = {
          badgeKey: badge.key,
          level: lvlSpec.level,
          earnedAt: now,
          metricNote: lvlSpec.conditionText,
        };
        awardMap.set(k, newAward);
        newlyUnlocked.push({
          badgeKey: badge.key,
          badgeName: badge.name,
          level: lvlSpec.level,
          metricNote: lvlSpec.conditionText,
        });
        previousLevelSatisfied = true;
      } else {
        // Progressive rule: cannot unlock Gold without Silver, or Silver without Bronze
        previousLevelSatisfied = false;
      }
    }
  }

  // Pass 2: Evaluate 'superstar' (Collect 10 different badge achievements)
  const distinctEarnedBadgeKeys = new Set<string>();
  for (const aw of awardMap.values()) {
    if (aw.badgeKey !== 'superstar') {
      distinctEarnedBadgeKeys.add(aw.badgeKey);
    }
  }

  const superstarKey = 'superstar::One-time';
  if (!awardMap.has(superstarKey) && distinctEarnedBadgeKeys.size >= 10) {
    const cond = 'Collect 10 different badge achievements.';
    awardMap.set(superstarKey, {
      badgeKey: 'superstar',
      level: 'One-time',
      earnedAt: now,
      metricNote: cond,
    });
    newlyUnlocked.push({
      badgeKey: 'superstar',
      badgeName: 'Superstar',
      level: 'One-time',
      metricNote: cond,
    });
  }

  // Build full catalogue view
  const catalogueStatus: BadgeEvaluationItem[] = BADGE_CATALOGUE.map((badge) => {
    const currentValue =
      badge.key === 'superstar'
        ? distinctEarnedBadgeKeys.size
        : getMetricForBadge(badge.key, params.metrics);

    let highestEarnedLevel: BadgeLevel | null = null;
    let nextTargetLevel: BadgeLevel | null = null;
    let nextTargetValue: number | null = null;

    const levels = badge.levels.map((lvlSpec) => {
      const aw = awardMap.get(`${badge.key}::${lvlSpec.level}`);
      const earned = Boolean(aw);
      if (earned) {
        highestEarnedLevel = lvlSpec.level;
      } else if (nextTargetLevel === null) {
        nextTargetLevel = lvlSpec.level;
        nextTargetValue = lvlSpec.target;
      }
      return {
        level: lvlSpec.level,
        target: lvlSpec.target,
        conditionText: lvlSpec.conditionText,
        earned,
        earnedAt: aw ? aw.earnedAt.toISOString() : null,
      };
    });

    return {
      key: badge.key,
      name: badge.name,
      category: badge.category,
      categoryLabel: badge.categoryLabel,
      note: badge.note,
      currentValue,
      highestEarnedLevel,
      nextTargetLevel,
      nextTargetValue,
      levels,
    };
  });

  const totalDistinctBadgesEarned = catalogueStatus.filter(
    (b) => b.highestEarnedLevel !== null,
  ).length;

  return {
    newlyUnlocked,
    catalogueStatus,
    earnedBadgesCount: totalDistinctBadgesEarned,
  };
}
