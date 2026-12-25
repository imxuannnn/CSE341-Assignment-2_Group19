import type pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createPrismaProgressRepository } from '../progress/repository.ts';
import { parseDateRangeFilter } from '../progress/analytics.ts';
import { STREAK_LEVELS, type BadgeLevel } from './catalogue.ts';
import {
  evaluateBadges,
  evaluateWeeklyStreak,
  getMondayWeekKey,
  getUtcDayKey,
  type BadgeEvaluationItem,
  type BadgeMetricSnapshot,
  type ExistingBadgeAward,
  type NewlyUnlockedBadge,
  type WeeklyStreakEvaluation,
} from './engine.ts';

export interface StudentWordGoalDto {
  id: string;
  targetWord: string;
  targetAccuracy: number;
  achieved: boolean;
  achievedAt: string | null;
}

export interface StudentRewardsOverviewDto {
  studentId: string;
  studentName: string;
  totalStars: number;
  earnedBadgesCount: number;
  streak: WeeklyStreakEvaluation & {
    streakLevels: typeof STREAK_LEVELS;
  };
  badgeCatalogue: BadgeEvaluationItem[];
  newlyUnlockedBadges: NewlyUnlockedBadge[];
  wordGoals: StudentWordGoalDto[];
}

export async function evaluateAndSyncStudentRewards(params: {
  studentUuid: string;
  getPrisma: () => PrismaClient;
  getPool: () => pg.Pool;
  now?: Date;
}): Promise<StudentRewardsOverviewDto> {
  const { studentUuid, getPrisma, getPool } = params;
  const now = params.now ?? new Date();
  const prisma = getPrisma();
  const progressRepo = createPrismaProgressRepository(getPrisma, getPool);

  const student = await progressRepo.findStudentRecord(studentUuid);
  if (!student) {
    throw new Error('Student profile not found.');
  }

  const [dataset, existingAwardRows, streakConfigRow, wordGoalRows, eventRows] =
    await Promise.all([
      progressRepo.loadStudentProgressDataset(student, parseDateRangeFilter({ range: 'all' }, now)),
      prisma.studentBadgeAward.findMany({
        where: { studentId: student.id },
        orderBy: { earnedAt: 'asc' },
      }),
      prisma.studentStreakConfig.findUnique({
        where: { studentId: student.id },
      }),
      prisma.studentWordGoal.findMany({
        where: { studentId: student.id },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.studentAchievementEvent.findMany({
        where: { studentId: student.id },
        orderBy: { occurredAt: 'asc' },
      }),
    ]);

  // Genuine synced attempts (exclude Failed upload attempts & unsynced offline attempts)
  const genuineSyncedAttempts = dataset.attempts.filter(
    (a) => a.isSynced && a.attemptStatus !== 'Failed',
  );

  // Check if any word goals are newly achieved based on genuine valid AI-assessed attempts
  const bestAccuracyByWord = new Map<string, { score: number; achievedAt: Date }>();
  for (const att of genuineSyncedAttempts) {
    if (
      att.assessmentStatus === 'Assessed' &&
      typeof att.accuracyScore === 'number' &&
      Number.isFinite(att.accuracyScore)
    ) {
      const key = att.targetWord.trim().toLowerCase();
      const prev = bestAccuracyByWord.get(key);
      if (!prev || att.accuracyScore > prev.score) {
        bestAccuracyByWord.set(key, {
          score: att.accuracyScore,
          achievedAt: att.attemptedAt,
        });
      }
    }
  }

  const updatedWordGoals: StudentWordGoalDto[] = [];
  let achievedWordGoalsCount = 0;

  for (const wg of wordGoalRows) {
    const key = wg.targetWord.trim().toLowerCase();
    const best = bestAccuracyByWord.get(key);
    let isAchieved = wg.achieved;
    let achievedAt = wg.achievedAt;

    if (!isAchieved && best && best.score >= wg.targetAccuracy) {
      isAchieved = true;
      achievedAt = best.achievedAt;
      await prisma.studentWordGoal.update({
        where: { id: wg.id },
        data: { achieved: true, achievedAt },
      });
    }

    if (isAchieved) achievedWordGoalsCount += 1;
    updatedWordGoals.push({
      id: wg.id,
      targetWord: wg.targetWord,
      targetAccuracy: wg.targetAccuracy,
      achieved: isAchieved,
      achievedAt: achievedAt ? achievedAt.toISOString() : null,
    });
  }

  // Evaluate Weekly Practice Streak (Mon-Sun, 1-5 days/week default 2)
  const weeklyGoalDays = streakConfigRow?.weeklyGoalDays ?? 2;
  const isPausedForHoliday = streakConfigRow?.isPausedForHoliday ?? false;
  const pausedWeekKeys = streakConfigRow?.pausedWeekKeys ?? [];
  const previousLongest = streakConfigRow?.longestStreakWeeks ?? 0;

  const streak = evaluateWeeklyStreak({
    validAttemptDates: genuineSyncedAttempts.map((a) => a.attemptedAt),
    weeklyGoalDays,
    isPausedForHoliday,
    pausedWeekKeys,
    previousLongestStreakWeeks: previousLongest,
    now,
  });

  // Persist streak state
  const currentWeekKey = getMondayWeekKey(now);
  const nextPausedWeeks = new Set(pausedWeekKeys);
  if (isPausedForHoliday) {
    nextPausedWeeks.add(currentWeekKey);
  }

  await prisma.studentStreakConfig.upsert({
    where: { studentId: student.id },
    update: {
      currentStreakWeeks: streak.currentStreakWeeks,
      longestStreakWeeks: streak.longestStreakWeeks,
      streakLevel: streak.streakLevel,
      comebackEligible: streak.comebackDetected,
      pausedWeekKeys: Array.from(nextPausedWeeks),
    },
    create: {
      studentId: student.id,
      weeklyGoalDays,
      isPausedForHoliday,
      pausedWeekKeys: Array.from(nextPausedWeeks),
      currentStreakWeeks: streak.currentStreakWeeks,
      longestStreakWeeks: streak.longestStreakWeeks,
      streakLevel: streak.streakLevel,
      comebackEligible: streak.comebackDetected,
    },
  });

  // Aggregate real metrics for all 17 badges
  const activityById = new Map(dataset.assignedActivities.map((a) => [a.id, a]));
  const completedActivityIds = new Set<string>();

  for (const prog of dataset.progressRecords) {
    if (prog.status === 'Completed') {
      completedActivityIds.add(prog.activityId);
    }
  }
  for (const ev of eventRows) {
    if (ev.eventType === 'ACTIVITY_COMPLETED' && ev.referenceId) {
      completedActivityIds.add(ev.referenceId);
    }
  }

  const completedWords = new Set<string>();
  const completedCategories = new Set<string>();
  for (const actId of completedActivityIds) {
    const act = activityById.get(actId);
    if (!act) continue;
    if (act.category.trim()) completedCategories.add(act.category.trim().toLowerCase());
    for (const tw of act.targetWords) {
      if (tw.word.trim()) completedWords.add(tw.word.trim().toLowerCase());
    }
  }

  const distinctPracticeDaysSet = new Set<string>();
  const distinctPractisedWordsSet = new Set<string>();
  const distinctPractisedPhonemesSet = new Set<string>();
  const attemptsByWord = new Map<string, typeof genuineSyncedAttempts>();

  for (const att of genuineSyncedAttempts) {
    distinctPracticeDaysSet.add(getUtcDayKey(att.attemptedAt));
    const wordKey = att.targetWord.trim().toLowerCase();
    if (wordKey) {
      distinctPractisedWordsSet.add(wordKey);
      const list = attemptsByWord.get(wordKey) ?? [];
      list.push(att);
      attemptsByWord.set(wordKey, list);
    }
    for (const ph of att.targetPhonemes) {
      if (ph.trim()) distinctPractisedPhonemesSet.add(ph.trim());
    }
    for (const phScore of att.phonemeLevelAccuracy ?? []) {
      if (phScore.phoneme.trim()) distinctPractisedPhonemesSet.add(phScore.phoneme.trim());
    }
  }

  // Never Give Up: retry a target word after receiving feedback
  let retriedTargetWordsAfterFeedback = 0;
  for (const list of attemptsByWord.values()) {
    if (list.length < 2) continue;
    const chronological = list
      .slice()
      .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());
    const hadEarlierFeedback = chronological
      .slice(0, chronological.length - 1)
      .some((a) => Boolean(a.feedback && a.feedback.trim()));
    if (hadEarlierFeedback) {
      retriedTargetWordsAfterFeedback += 1;
    }
  }

  const refAudioActivities = new Set(
    eventRows
      .filter((e) => e.eventType === 'REFERENCE_AUDIO_LISTENED' && e.referenceId)
      .map((e) => e.referenceId),
  );
  const learningSessionsCount = eventRows.filter(
    (e) => e.eventType === 'LEARNING_SESSION',
  ).length;
  const achievedLearningGoalsCount = eventRows.filter(
    (e) => e.eventType === 'LEARNING_GOAL_ACHIEVED',
  ).length;
  const completedLearningPlansCount = eventRows.filter(
    (e) => e.eventType === 'LEARNING_PLAN_COMPLETED',
  ).length;

  const metrics: BadgeMetricSnapshot = {
    completedActivitiesCount: completedActivityIds.size,
    validSubmittedAttemptsCount: genuineSyncedAttempts.length,
    distinctReferenceAudioActivities: refAudioActivities.size,
    learningSessionsCount,
    validPracticeAttemptsCount: genuineSyncedAttempts.length,
    distinctPracticeDays: distinctPracticeDaysSet.size,
    retriedTargetWordsAfterFeedback,
    achievedLearningGoalsCount,
    distinctPractisedWords: distinctPractisedWordsSet.size,
    distinctCompletedWords: completedWords.size,
    distinctPractisedPhonemes: distinctPractisedPhonemesSet.size,
    achievedWordPronunciationGoals: achievedWordGoalsCount,
    completedLearningPlansCount,
    distinctCompletedCategories: completedCategories.size,
    comebackDetected: streak.comebackDetected,
  };

  const existingAwards: ExistingBadgeAward[] = existingAwardRows.map((row) => ({
    badgeKey: row.badgeKey,
    level: row.level as BadgeLevel,
    earnedAt: row.earnedAt,
    metricNote: row.metricNote,
  }));

  const badgeResult = evaluateBadges({
    metrics,
    existingAwards,
    now,
  });

  // Persist any newly unlocked badge awards (no duplicates)
  if (badgeResult.newlyUnlocked.length > 0) {
    await prisma.studentBadgeAward.createMany({
      data: badgeResult.newlyUnlocked.map((b) => ({
        studentId: student.id,
        badgeKey: b.badgeKey,
        level: b.level,
        earnedAt: now,
        metricNote: b.metricNote,
      })),
      skipDuplicates: true,
    });

    // Keep Student.badges summary array in sync with earned badge names
    const earnedNames = badgeResult.catalogueStatus
      .filter((b) => b.highestEarnedLevel !== null)
      .map((b) => b.name);
    await prisma.student.update({
      where: { id: student.id },
      data: { badges: earnedNames },
    });
  }

  return {
    studentId: student.id,
    studentName: student.name,
    totalStars: student.stars,
    earnedBadgesCount: badgeResult.earnedBadgesCount,
    streak: {
      ...streak,
      streakLevels: STREAK_LEVELS,
    },
    badgeCatalogue: badgeResult.catalogueStatus,
    newlyUnlockedBadges: badgeResult.newlyUnlocked,
    wordGoals: updatedWordGoals,
  };
}
