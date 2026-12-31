import type {
  AccuracyTrendPointDto,
  ActivityCompletionOverviewDto,
  ActivityCompletionStatus,
  ActivityProgressItemDto,
  AssessmentStatus,
  DateRangeFilter,
  DateRangePreset,
  EngagementStatisticsDto,
  ImprovementIndicatorItemDto,
  ImprovementLabel,
  LearningProgressSummaryDto,
  PhonemePerformanceDto,
  PracticeAttemptDto,
  RawActivityProgressRecord,
  RawAssignedActivity,
  RawAttemptRecord,
  RawClassRecord,
  RawRewardSummary,
  RawStudentRecord,
  RawTeacherRecord,
  RewardsDetailDto,
  RewardTransactionDto,
  StudentProfileSummaryDto,
  TargetWordPerformanceDto,
} from './types.ts';

const VALID_PRESETS: DateRangePreset[] = ['7d', '30d', '3m', 'all', 'custom'];

/**
 * Parse and validate date-range query parameters.
 * Throws an Error with message if custom dates are invalid.
 */
export function parseDateRangeFilter(
  query: {
    range?: unknown;
    startDate?: unknown;
    endDate?: unknown;
  },
  now: Date = new Date(),
): DateRangeFilter {
  const rawPreset = typeof query.range === 'string' ? query.range.trim().toLowerCase() : 'all';
  const preset: DateRangePreset = VALID_PRESETS.includes(rawPreset as DateRangePreset)
    ? (rawPreset as DateRangePreset)
    : 'all';

  if (preset === 'all') {
    return {
      preset: 'all',
      startDate: null,
      endDate: null,
      startIso: null,
      endIso: null,
      label: 'All Time',
    };
  }

  if (preset === '7d' || preset === '30d' || preset === '3m') {
    const end = new Date(now);
    const start = new Date(now);
    if (preset === '7d') {
      start.setUTCDate(start.getUTCDate() - 7);
      start.setUTCHours(0, 0, 0, 0);
      return {
        preset,
        startDate: start,
        endDate: end,
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        label: 'Last 7 Days',
      };
    }
    if (preset === '30d') {
      start.setUTCDate(start.getUTCDate() - 30);
      start.setUTCHours(0, 0, 0, 0);
      return {
        preset,
        startDate: start,
        endDate: end,
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        label: 'Last 30 Days',
      };
    }
    start.setUTCMonth(start.getUTCMonth() - 3);
    start.setUTCHours(0, 0, 0, 0);
    return {
      preset,
      startDate: start,
      endDate: end,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      label: 'Last 3 Months',
    };
  }

  // Custom date range
  const rawStart = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const rawEnd = typeof query.endDate === 'string' ? query.endDate.trim() : '';

  if (!rawStart && !rawEnd) {
    return {
      preset: 'custom',
      startDate: null,
      endDate: null,
      startIso: null,
      endIso: null,
      label: 'Custom Date Range (All Dates)',
    };
  }

  let startDate: Date | null = null;
  let endDate: Date | null = null;

  if (rawStart) {
    const parsed = parseDateBoundary(rawStart, 'start');
    if (!parsed) {
      throw new DateRangeValidationError('Invalid startDate format. Expected YYYY-MM-DD.');
    }
    startDate = parsed;
  }

  if (rawEnd) {
    const parsed = parseDateBoundary(rawEnd, 'end');
    if (!parsed) {
      throw new DateRangeValidationError('Invalid endDate format. Expected YYYY-MM-DD.');
    }
    endDate = parsed;
  }

  if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
    throw new DateRangeValidationError('startDate must not be after endDate.');
  }

  const labelParts = [rawStart || 'Beginning', rawEnd || 'Present'];
  return {
    preset: 'custom',
    startDate,
    endDate,
    startIso: startDate ? startDate.toISOString() : null,
    endIso: endDate ? endDate.toISOString() : null,
    label: `${labelParts[0]} to ${labelParts[1]}`,
  };
}

export class DateRangeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DateRangeValidationError';
  }
}

function parseDateBoundary(value: string, kind: 'start' | 'end'): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const suffix = kind === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
    const d = new Date(`${value}${suffix}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isWithinDateRange(date: Date, filter: DateRangeFilter): boolean {
  const ts = date.getTime();
  if (filter.startDate && ts < filter.startDate.getTime()) return false;
  if (filter.endDate && ts > filter.endDate.getTime()) return false;
  return true;
}

/**
 * Rule 3.5 & 12.1: Only valid AI-assessed attempts with finite accuracy in [0, 100]
 * contribute to pronunciation accuracy calculations.
 */
export function isValidAssessedAttempt(
  attempt: Pick<RawAttemptRecord, 'assessmentStatus' | 'accuracyScore' | 'isSynced'>,
): attempt is Pick<RawAttemptRecord, 'assessmentStatus' | 'accuracyScore' | 'isSynced'> & {
  accuracyScore: number;
} {
  if (!attempt.isSynced) return false;
  if (attempt.assessmentStatus !== 'Assessed') return false;
  if (typeof attempt.accuracyScore !== 'number' || !Number.isFinite(attempt.accuracyScore)) {
    return false;
  }
  return attempt.accuracyScore >= 0 && attempt.accuracyScore <= 100;
}

export function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeAverageAccuracy(
  attempts: ReadonlyArray<Pick<RawAttemptRecord, 'assessmentStatus' | 'accuracyScore' | 'isSynced'>>,
): { average: number | null; validCount: number } {
  const valid = attempts.filter(isValidAssessedAttempt);
  if (valid.length === 0) {
    return { average: null, validCount: 0 };
  }
  const sum = valid.reduce((acc, item) => acc + item.accuracyScore, 0);
  return {
    average: roundOneDecimal(sum / valid.length),
    validCount: valid.length,
  };
}

export function buildStudentProfileSummary(params: {
  student: RawStudentRecord;
  classroom: RawClassRecord | null;
  teacher: RawTeacherRecord | null;
  assignedActivities: RawAssignedActivity[];
}): StudentProfileSummaryDto {
  const { student, classroom, teacher, assignedActivities } = params;

  // Derive learning level strictly from actual student record or uniform assigned LessonActivity difficulty if present
  let learningLevel: string | null = student.learningLevel;
  if (!learningLevel) {
    const levels = Array.from(
      new Set(
        assignedActivities
          .map((a) => a.difficultyLevel)
          .filter((lvl): lvl is string => Boolean(lvl && lvl.trim())),
      ),
    );
    if (levels.length === 1) {
      learningLevel = formatDifficultyLabel(levels[0]!);
    } else if (levels.length > 1) {
      learningLevel = levels.map(formatDifficultyLabel).join(' / ');
    }
  }

  return {
    id: student.id,
    studentId: student.studentId,
    name: student.name,
    avatar: student.avatar,
    assignedClass: classroom
      ? {
          id: classroom.id,
          name: classroom.name,
          classCode: classroom.classCode,
        }
      : null,
    assignedTeacher: teacher
      ? {
          id: teacher.id,
          name: teacher.name,
          email: teacher.email,
        }
      : null,
    learningLevel,
    learningGoals: {
      dailyGoalWords: student.dailyGoalWords > 0 ? student.dailyGoalWords : null,
      wordsCompletedToday: student.wordsCompletedToday,
      teacherNotes: student.teacherNotes.trim() ? student.teacherNotes.trim() : null,
      planGoals: student.learningGoals,
    },
    preferences: student.preferences,
    lastAccessedAt: student.lastAccessedAt.toISOString(),
  };
}

function formatDifficultyLabel(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper === 'BEGINNER') return 'Beginner';
  if (upper === 'INTERMEDIATE') return 'Intermediate';
  if (upper === 'ADVANCED') return 'Advanced';
  return raw.trim();
}

/**
 * Rule 3.2, 3.3, 4, 12.4, 12.5:
 * - Completed status comes ONLY from actual activity progress completion records.
 * - Making practice attempts NEVER automatically marks an activity as Completed.
 * - If an activity is not Completed, it is In Progress when an explicit IN_PROGRESS record exists
 *   OR when the student has started practising it (>= 1 synced attempt). Otherwise Not Started.
 */
export function buildActivityCompletionOverview(params: {
  assignedActivities: RawAssignedActivity[];
  progressRecords: RawActivityProgressRecord[];
  allSyncedAttempts: RawAttemptRecord[];
  periodAttempts: RawAttemptRecord[];
}): ActivityCompletionOverviewDto {
  const { assignedActivities, progressRecords, allSyncedAttempts, periodAttempts } = params;
  const progressByActivity = new Map<string, RawActivityProgressRecord>();
  for (const rec of progressRecords) {
    progressByActivity.set(rec.activityId, rec);
  }

  const totalAttemptsByActivity = new Map<string, RawAttemptRecord[]>();
  for (const att of allSyncedAttempts) {
    if (!att.activityId) continue;
    const list = totalAttemptsByActivity.get(att.activityId) ?? [];
    list.push(att);
    totalAttemptsByActivity.set(att.activityId, list);
  }

  const periodAttemptsByActivity = new Map<string, RawAttemptRecord[]>();
  for (const att of periodAttempts) {
    if (!att.activityId) continue;
    const list = periodAttemptsByActivity.get(att.activityId) ?? [];
    list.push(att);
    periodAttemptsByActivity.set(att.activityId, list);
  }

  let completed = 0;
  let inProgress = 0;
  let notStarted = 0;

  const items: ActivityProgressItemDto[] = assignedActivities.map((act) => {
    const prog = progressByActivity.get(act.id);
    const actAttempts = totalAttemptsByActivity.get(act.id) ?? [];
    const periodActAttempts = (periodAttemptsByActivity.get(act.id) ?? [])
      .slice()
      .sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime());
    const attemptsInPeriod = periodActAttempts.length;

    const validPeriodScores = periodActAttempts
      .filter(isValidAssessedAttempt)
      .map((a) => roundOneDecimal(a.accuracyScore));

    const highestAccuracy =
      validPeriodScores.length > 0 ? Math.max(...validPeriodScores) : null;

    const latestPeriodAttempt = periodActAttempts[0] ?? null;
    const latestAssessmentStatus = latestPeriodAttempt
      ? latestPeriodAttempt.assessmentStatus
      : null;
    const latestAccuracy =
      latestPeriodAttempt && isValidAssessedAttempt(latestPeriodAttempt)
        ? roundOneDecimal(latestPeriodAttempt.accuracyScore)
        : null;

    let lastPracticedDate: Date | null = null;
    for (const att of periodActAttempts.length > 0 ? periodActAttempts : actAttempts) {
      if (!lastPracticedDate || att.attemptedAt.getTime() > lastPracticedDate.getTime()) {
        lastPracticedDate = att.attemptedAt;
      }
    }

    let status: ActivityCompletionStatus = 'Not Started';
    if (prog?.status === 'Completed') {
      status = 'Completed';
      completed += 1;
    } else if (prog?.status === 'In Progress' || actAttempts.length > 0) {
      status = 'In Progress';
      inProgress += 1;
    } else {
      status = 'Not Started';
      notStarted += 1;
    }

    const targetWordsCount = Math.max(0, act.targetWords.length);
    let progressPct = 0;
    if (status === 'Completed') {
      progressPct = 100;
    } else if (typeof prog?.progressPct === 'number' && Number.isFinite(prog.progressPct)) {
      progressPct = Math.min(99, Math.max(0, Math.round(prog.progressPct)));
    } else if (
      typeof prog?.completedTargetsCount === 'number' &&
      targetWordsCount > 0 &&
      prog.completedTargetsCount > 0
    ) {
      progressPct = Math.min(99, Math.round((prog.completedTargetsCount / targetWordsCount) * 100));
    } else if (status === 'In Progress' && targetWordsCount > 0) {
      // Count distinct target words practised in this activity, capped below 100% since completion requires a completion record
      const practisedWords = new Set(
        actAttempts.map((a) => normalizeWordKey(a.targetWord)).filter(Boolean),
      );
      const matchedTargets = act.targetWords.filter((t) =>
        practisedWords.has(normalizeWordKey(t.word)),
      ).length;
      progressPct =
        matchedTargets > 0
          ? Math.min(90, Math.max(15, Math.round((matchedTargets / targetWordsCount) * 90)))
          : 25;
    } else if (status === 'In Progress') {
      progressPct = 25;
    }

    return {
      activityId: act.id,
      title: act.title,
      category: act.category,
      activityType: act.activityType,
      difficultyLevel: act.difficultyLevel ? formatDifficultyLabel(act.difficultyLevel) : null,
      targetWords: act.targetWords.map((tw) => tw.word),
      targetWordsCount,
      completedTargetsCount: prog?.completedTargetsCount ?? null,
      status,
      progressPct,
      attemptsInPeriod,
      totalAttempts: actAttempts.length,
      highestAccuracy,
      latestAccuracy,
      latestAssessmentStatus,
      lastPracticedAt: lastPracticedDate ? lastPracticedDate.toISOString() : null,
      completedAt: prog?.completedAt ? prog.completedAt.toISOString() : null,
    };
  });

  const totalAssigned = assignedActivities.length;
  const completionRatePct =
    totalAssigned > 0 ? roundOneDecimal((completed / totalAssigned) * 100) : null;

  return {
    totalAssigned,
    completed,
    inProgress,
    notStarted,
    completionRatePct,
    activities: items,
  };
}

export function computePracticeDuration(
  attempts: ReadonlyArray<Pick<RawAttemptRecord, 'durationSeconds' | 'isSynced'>>,
): { available: boolean; totalSeconds: number | null } {
  let hasAnyValidDuration = false;
  let total = 0;

  for (const att of attempts) {
    if (!att.isSynced) continue;
    if (
      typeof att.durationSeconds === 'number' &&
      Number.isFinite(att.durationSeconds) &&
      att.durationSeconds > 0
    ) {
      hasAnyValidDuration = true;
      total += Math.round(att.durationSeconds);
    }
  }

  return hasAnyValidDuration
    ? { available: true, totalSeconds: total }
    : { available: false, totalSeconds: null };
}

export function buildLearningProgressSummary(params: {
  activityCompletion: ActivityCompletionOverviewDto;
  periodAttempts: RawAttemptRecord[];
  rewards: RawRewardSummary;
}): LearningProgressSummaryDto {
  const { activityCompletion, periodAttempts, rewards } = params;
  const syncedPeriodAttempts = periodAttempts.filter((a) => a.isSynced);
  const { average, validCount } = computeAverageAccuracy(syncedPeriodAttempts);
  const duration = computePracticeDuration(syncedPeriodAttempts);

  // Avoid double-counting rewards while never letting partial reward_transactions hide real attempt stars.
  const attemptPeriodStars = syncedPeriodAttempts.reduce(
    (sum, a) => sum + Math.max(0, a.starsEarned || 0),
    0,
  );
  const periodStarsEarned =
    typeof rewards.transactionsInRangeStars === 'number'
      ? Math.max(rewards.transactionsInRangeStars, attemptPeriodStars)
      : attemptPeriodStars;

  return {
    assignedActivities: activityCompletion.totalAssigned,
    completedActivities: activityCompletion.completed,
    activitiesInProgress: activityCompletion.inProgress,
    activitiesNotStarted: activityCompletion.notStarted,
    completionRatePct: activityCompletion.completionRatePct,
    totalPracticeAttempts: syncedPeriodAttempts.length,
    averagePronunciationAccuracy: average,
    validAssessmentCount: validCount,
    rewards: {
      totalStars: rewards.totalStars,
      periodStarsEarned,
      badges: rewards.badges,
    },
    practiceTime: {
      available: duration.available,
      totalSeconds: duration.totalSeconds,
    },
  };
}

const PLATFORM_BADGE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  'First Step': 'Milestone badge unlocked upon completing your first activity.',
  'First Word': 'Milestone badge unlocked upon earning 5 pronunciation stars.',
  'Brave Speaker': 'Milestone badge unlocked upon earning 10 pronunciation stars.',
  'Practice Pal': 'Milestone badge unlocked upon completing 5 activities.',
  'Star Listener': 'Milestone badge unlocked upon earning 15 pronunciation stars.',
  'Voice Champion': 'Milestone badge unlocked upon earning 25 pronunciation stars.',
  'Super Speaker': 'Milestone badge unlocked upon completing 10 activities.',
};

export function buildRewardsDetail(params: {
  periodAttempts: ReadonlyArray<RawAttemptRecord>;
  rewards: RawRewardSummary;
  activityTitleMap: ReadonlyMap<string, string>;
}): RewardsDetailDto {
  const { periodAttempts, rewards, activityTitleMap } = params;
  const syncedPeriod = periodAttempts.filter((a) => a.isSynced);

  const earnedBadges = rewards.badges.map((name) => {
    const recordedDate = rewards.badgeEarnedDates?.[name] ?? null;
    return {
      name,
      description: PLATFORM_BADGE_DESCRIPTIONS[name] ?? null,
      earnedAt: recordedDate ? recordedDate.toISOString() : null,
    };
  });

  let transactions: RewardTransactionDto[];
  if (rewards.explicitTransactions && rewards.explicitTransactions.length > 0) {
    transactions = rewards.explicitTransactions
      .slice()
      .sort((a, b) => b.awardedAt.getTime() - a.awardedAt.getTime())
      .map((tx) => ({
        id: tx.id,
        source: 'reward_transaction',
        label: tx.label,
        activityName: null,
        starsEarned: tx.starsEarned,
        awardedAt: tx.awardedAt.toISOString(),
      }));
  } else {
    transactions = syncedPeriod
      .filter((a) => (a.starsEarned || 0) > 0)
      .slice()
      .sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime())
      .map((a) => ({
        id: a.id,
        source: 'practice_attempt',
        label: `Pronunciation practice: "${a.targetWord}"`,
        activityName:
          a.activityName || activityTitleMap.get(a.activityId) || null,
        starsEarned: a.starsEarned,
        awardedAt: a.attemptedAt.toISOString(),
      }));
  }

  const attemptPeriodStars = syncedPeriod.reduce(
    (sum, a) => sum + Math.max(0, a.starsEarned || 0),
    0,
  );
  const periodStarsEarned =
    typeof rewards.transactionsInRangeStars === 'number'
      ? Math.max(rewards.transactionsInRangeStars, attemptPeriodStars)
      : attemptPeriodStars;

  return {
    totalStars: rewards.totalStars,
    periodStarsEarned,
    earnedBadges,
    transactions,
  };
}

export function buildAccuracyTrend(
  periodAttempts: ReadonlyArray<RawAttemptRecord>,
  activityTitleMap: ReadonlyMap<string, string>,
): AccuracyTrendPointDto[] {
  const validChronological = periodAttempts
    .filter(isValidAssessedAttempt)
    .slice()
    .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());

  return validChronological.map((att, index) => ({
    attemptId: att.id,
    sequence: index + 1,
    attemptedAt: att.attemptedAt.toISOString(),
    targetWord: att.targetWord,
    activityName:
      att.activityName || activityTitleMap.get(att.activityId) || 'Pronunciation Practice',
    accuracyScore: roundOneDecimal(att.accuracyScore),
  }));
}

function normalizeWordKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ');
}

function classifyWordIndicator(params: {
  chronologicalValidScores: number[];
  averageAccuracy: number | null;
  unsuccessfulCount: number;
}): ImprovementLabel {
  const { chronologicalValidScores, averageAccuracy, unsuccessfulCount } = params;

  if (chronologicalValidScores.length === 0 || averageAccuracy === null) {
    if (unsuccessfulCount >= 2) {
      return 'Needs More Practice';
    }
    return 'Not Yet Assessed';
  }

  if (averageAccuracy < 70 || unsuccessfulCount >= 2) {
    // Check if most recent score improved strongly above 75 despite earlier low scores
    if (chronologicalValidScores.length >= 2) {
      const first = chronologicalValidScores[0]!;
      const latest = chronologicalValidScores[chronologicalValidScores.length - 1]!;
      if (latest >= 75 && latest - first >= 10) {
        return 'Improving';
      }
    }
    return 'Needs More Practice';
  }

  if (chronologicalValidScores.length >= 2) {
    const mid = Math.floor(chronologicalValidScores.length / 2);
    const earlier = chronologicalValidScores.slice(0, mid);
    const recent = chronologicalValidScores.slice(mid);
    const earlierAvg = earlier.reduce((s, v) => s + v, 0) / earlier.length;
    const recentAvg = recent.reduce((s, v) => s + v, 0) / recent.length;

    if (recentAvg - earlierAvg >= 5) {
      return 'Improving';
    }
    if (earlierAvg - recentAvg > 10 && recentAvg < 75) {
      return 'Needs More Practice';
    }
  }

  return 'Consistent';
}

export function buildTargetWordPerformance(
  periodAttempts: ReadonlyArray<RawAttemptRecord>,
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
): TargetWordPerformanceDto[] {
  const synced = periodAttempts.filter((a) => a.isSynced && a.targetWord.trim().length > 0);

  // Map known phonemes from assigned activities by normalized word
  const phonemesByWord = new Map<string, string[]>();
  for (const act of assignedActivities) {
    for (const target of act.targetWords) {
      const key = normalizeWordKey(target.word);
      if (key && target.phonemes.length > 0 && !phonemesByWord.has(key)) {
        phonemesByWord.set(key, target.phonemes);
      }
    }
  }

  const groups = new Map<string, RawAttemptRecord[]>();
  for (const att of synced) {
    const key = normalizeWordKey(att.targetWord);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(att);
    groups.set(key, list);
  }

  const rows: TargetWordPerformanceDto[] = [];

  for (const [key, list] of groups.entries()) {
    const chronological = list
      .slice()
      .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());
    const latestAttempt = chronological[chronological.length - 1]!;

    const validAssessed = chronological.filter(isValidAssessedAttempt);
    const validScores = validAssessed.map((a) => roundOneDecimal(a.accuracyScore));

    const latestAccuracy =
      validScores.length > 0 ? validScores[validScores.length - 1]! : null;
    const averageAccuracy =
      validScores.length > 0
        ? roundOneDecimal(validScores.reduce((s, v) => s + v, 0) / validScores.length)
        : null;

    const unsuccessfulCount = chronological.filter(
      (a) => a.assessmentStatus === 'Failed' || a.assessmentStatus === 'Inconclusive',
    ).length;

    const attemptPhonemes =
      chronological.find((a) => a.targetPhonemes.length > 0)?.targetPhonemes ?? [];
    const targetPhonemes =
      attemptPhonemes.length > 0 ? attemptPhonemes : (phonemesByWord.get(key) ?? []);

    let statusToShow: AssessmentStatus = latestAttempt.assessmentStatus;
    if (statusToShow === 'Not Assessed' && validAssessed.length > 0) {
      statusToShow = 'Assessed';
    }

    const indicator = classifyWordIndicator({
      chronologicalValidScores: validScores,
      averageAccuracy,
      unsuccessfulCount,
    });

    rows.push({
      targetWord: latestAttempt.targetWord.trim(),
      targetPhonemes,
      totalAttempts: chronological.length,
      validAssessmentCount: validAssessed.length,
      latestAccuracy,
      averageAccuracy,
      assessmentStatus: statusToShow,
      unsuccessfulCount,
      lastPracticedAt: latestAttempt.attemptedAt.toISOString(),
      indicator,
    });
  }

  // Sort: words needing practice first, then by most attempts / alphabetical
  const priorityOrder: Record<ImprovementLabel, number> = {
    'Needs More Practice': 0,
    Improving: 1,
    Consistent: 2,
    'Not Yet Assessed': 3,
  };

  rows.sort((a, b) => {
    const pDiff = priorityOrder[a.indicator] - priorityOrder[b.indicator];
    if (pDiff !== 0) return pDiff;
    if (b.totalAttempts !== a.totalAttempts) return b.totalAttempts - a.totalAttempts;
    return a.targetWord.localeCompare(b.targetWord);
  });

  return rows;
}

/**
 * Aggregate accuracy by individual phoneme strictly from valid Assessed attempts
 * that actually contain stored phonemeLevelAccuracy scores.
 */
export function buildPhonemePerformance(
  periodAttempts: ReadonlyArray<RawAttemptRecord>,
): PhonemePerformanceDto[] {
  const validWithPhonemes = periodAttempts
    .filter(isValidAssessedAttempt)
    .filter((a) => Array.isArray(a.phonemeLevelAccuracy) && a.phonemeLevelAccuracy.length > 0)
    .slice()
    .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());

  const byPhoneme = new Map<
    string,
    Array<{ accuracy: number; word: string; attemptedAt: Date }>
  >();

  for (const att of validWithPhonemes) {
    for (const ph of att.phonemeLevelAccuracy ?? []) {
      const symbol = ph.phoneme.trim();
      if (!symbol) continue;
      if (typeof ph.accuracy !== 'number' || !Number.isFinite(ph.accuracy)) continue;
      if (ph.accuracy < 0 || ph.accuracy > 100) continue;

      const list = byPhoneme.get(symbol) ?? [];
      list.push({
        accuracy: roundOneDecimal(ph.accuracy),
        word: att.targetWord.trim(),
        attemptedAt: att.attemptedAt,
      });
      byPhoneme.set(symbol, list);
    }
  }

  const rows: PhonemePerformanceDto[] = [];
  for (const [phoneme, entries] of byPhoneme.entries()) {
    const scores = entries.map((e) => e.accuracy);
    const sum = scores.reduce((acc, s) => acc + s, 0);
    const averageAccuracy = roundOneDecimal(sum / scores.length);
    const latestAccuracy = scores[scores.length - 1]!;
    const lastPracticedAt = entries[entries.length - 1]!.attemptedAt.toISOString();
    const words = Array.from(new Set(entries.map((e) => e.word).filter(Boolean)));

    const indicator = classifyWordIndicator({
      chronologicalValidScores: scores,
      averageAccuracy,
      unsuccessfulCount: 0,
    });

    rows.push({
      phoneme,
      totalAssessments: entries.length,
      latestAccuracy,
      averageAccuracy,
      words,
      lastPracticedAt,
      indicator,
    });
  }

  const priorityOrder: Record<ImprovementLabel, number> = {
    'Needs More Practice': 0,
    Improving: 1,
    Consistent: 2,
    'Not Yet Assessed': 3,
  };

  rows.sort((a, b) => {
    const pDiff = priorityOrder[a.indicator] - priorityOrder[b.indicator];
    if (pDiff !== 0) return pDiff;
    return (a.averageAccuracy ?? 0) - (b.averageAccuracy ?? 0);
  });

  return rows;
}

export function buildEngagementStatistics(params: {
  periodAttempts: ReadonlyArray<RawAttemptRecord>;
  activityCompletion: ActivityCompletionOverviewDto;
  rewards: RawRewardSummary;
}): EngagementStatisticsDto {
  const { periodAttempts, activityCompletion, rewards } = params;
  const synced = periodAttempts.filter((a) => a.isSynced);
  const uniqueWords = new Set(
    synced.map((a) => normalizeWordKey(a.targetWord)).filter(Boolean),
  );
  const duration = computePracticeDuration(synced);
  const attemptPeriodStars = synced.reduce((s, a) => s + Math.max(0, a.starsEarned || 0), 0);
  const periodStarsEarned =
    typeof rewards.transactionsInRangeStars === 'number'
      ? Math.max(rewards.transactionsInRangeStars, attemptPeriodStars)
      : attemptPeriodStars;

  return {
    totalPracticeAttempts: synced.length,
    completedActivities: activityCompletion.completed,
    uniqueTargetWordsPractised: uniqueWords.size,
    totalStarsEarned: rewards.totalStars,
    periodStarsEarned,
    badgesEarnedCount: rewards.badges.length,
    totalPracticeDurationSeconds: duration.totalSeconds,
    practiceDurationAvailable: duration.available,
  };
}

export function buildImprovementIndicators(params: {
  targetWords: ReadonlyArray<TargetWordPerformanceDto>;
  activityCompletion: ActivityCompletionOverviewDto;
  now?: Date;
}): ImprovementIndicatorItemDto[] {
  const { targetWords, activityCompletion, now = new Date() } = params;
  const indicators: ImprovementIndicatorItemDto[] = [];
  const staleThresholdMs = 14 * 24 * 60 * 60 * 1000;

  for (const word of targetWords) {
    if (word.indicator === 'Needs More Practice') {
      const reasons: string[] = [];
      if (word.averageAccuracy !== null && word.averageAccuracy < 70) {
        reasons.push(`average accuracy is ${word.averageAccuracy}% across ${word.validAssessmentCount} valid assessment${word.validAssessmentCount === 1 ? '' : 's'}`);
      }
      if (word.unsuccessfulCount >= 2) {
        reasons.push(`${word.unsuccessfulCount} attempts returned inconclusive or failed assessments`);
      }
      indicators.push({
        id: `word-${normalizeWordKey(word.targetWord)}`,
        category: 'word',
        subject: word.targetWord,
        label: 'Needs More Practice',
        reason:
          reasons.length > 0
            ? `Recommended for guided review: ${reasons.join('; ')}.`
            : 'Recommended for additional guided pronunciation practice.',
        metricText:
          word.averageAccuracy !== null
            ? `Avg ${word.averageAccuracy}% · ${word.totalAttempts} attempt${word.totalAttempts === 1 ? '' : 's'}`
            : `${word.totalAttempts} attempt${word.totalAttempts === 1 ? '' : 's'}`,
      });
    } else if (word.indicator === 'Improving') {
      indicators.push({
        id: `word-${normalizeWordKey(word.targetWord)}`,
        category: 'word',
        subject: word.targetWord,
        label: 'Improving',
        reason: 'Recent assessed pronunciation attempts show positive accuracy gains.',
        metricText:
          word.latestAccuracy !== null
            ? `Latest ${word.latestAccuracy}% (Avg ${word.averageAccuracy}%)`
            : null,
      });
    } else if (word.indicator === 'Consistent') {
      indicators.push({
        id: `word-${normalizeWordKey(word.targetWord)}`,
        category: 'word',
        subject: word.targetWord,
        label: 'Consistent',
        reason: 'Pronunciation accuracy remains steady across valid assessed attempts.',
        metricText: word.averageAccuracy !== null ? `Avg ${word.averageAccuracy}%` : null,
      });
    } else {
      indicators.push({
        id: `word-${normalizeWordKey(word.targetWord)}`,
        category: 'word',
        subject: word.targetWord,
        label: 'Not Yet Assessed',
        reason:
          'Practised by the student, but no valid AI pronunciation assessment score has been recorded yet.',
        metricText: `${word.totalAttempts} attempt${word.totalAttempts === 1 ? '' : 's'}`,
      });
    }
  }

  for (const act of activityCompletion.activities) {
    if (act.status === 'Completed') continue;

    if (act.status === 'Not Started') {
      indicators.push({
        id: `activity-${act.activityId}`,
        category: 'activity',
        subject: act.title,
        label: 'Not Yet Assessed',
        reason: 'Assigned activity has not been started yet.',
        metricText:
          act.targetWordsCount > 0
            ? `${act.targetWordsCount} target word${act.targetWordsCount === 1 ? '' : 's'}`
            : 'Assigned',
      });
      continue;
    }

    const lastTs = act.lastPracticedAt ? new Date(act.lastPracticedAt).getTime() : null;
    const isStale = lastTs !== null && now.getTime() - lastTs > staleThresholdMs;

    indicators.push({
      id: `activity-${act.activityId}`,
      category: 'activity',
      subject: act.title,
      label: 'Needs More Practice',
      reason: isStale
        ? 'Activity is in progress with no recent practice in the past 14 days.'
        : 'Activity is currently in progress and has not yet been completed.',
      metricText: `${act.progressPct}% progress · ${act.totalAttempts} attempt${act.totalAttempts === 1 ? '' : 's'}`,
    });
  }

  return indicators;
}

export function toPracticeAttemptDto(
  att: RawAttemptRecord,
  studentName: string,
  activityTitleMap: ReadonlyMap<string, string>,
): PracticeAttemptDto {
  const validScore = isValidAssessedAttempt(att) ? roundOneDecimal(att.accuracyScore) : null;
  return {
    id: att.id,
    studentId: att.studentId,
    studentName,
    targetWord: att.targetWord,
    targetPhonemes: att.targetPhonemes,
    activityId: att.activityId,
    activityName:
      att.activityName || activityTitleMap.get(att.activityId) || 'Pronunciation Practice',
    attemptedAt: att.attemptedAt.toISOString(),
    attemptStatus: att.attemptStatus,
    assessmentStatus: att.assessmentStatus,
    accuracyScore: validScore,
    feedback: att.feedback,
    encouragementTip: att.encouragementTip,
    starsEarned: att.starsEarned,
    durationSeconds:
      typeof att.durationSeconds === 'number' &&
      Number.isFinite(att.durationSeconds) &&
      att.durationSeconds > 0
        ? Math.round(att.durationSeconds)
        : null,
    audioUrl: att.audioUrl && att.audioUrl.trim() ? att.audioUrl.trim() : null,
    aiProvider: att.aiProvider && att.aiProvider.trim() ? att.aiProvider.trim() : null,
    wordLevelAccuracy: att.wordLevelAccuracy,
    phonemeLevelAccuracy: att.phonemeLevelAccuracy,
  };
}
