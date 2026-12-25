import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  evaluateBadges,
  evaluateWeeklyStreak,
  type BadgeMetricSnapshot,
  type ExistingBadgeAward,
} from './engine.ts';

function emptyMetrics(overrides: Partial<BadgeMetricSnapshot> = {}): BadgeMetricSnapshot {
  return {
    completedActivitiesCount: 0,
    validSubmittedAttemptsCount: 0,
    distinctReferenceAudioActivities: 0,
    learningSessionsCount: 0,
    validPracticeAttemptsCount: 0,
    distinctPracticeDays: 0,
    retriedTargetWordsAfterFeedback: 0,
    achievedLearningGoalsCount: 0,
    distinctPractisedWords: 0,
    distinctCompletedWords: 0,
    distinctPractisedPhonemes: 0,
    achievedWordPronunciationGoals: 0,
    completedLearningPlansCount: 0,
    distinctCompletedCategories: 0,
    comebackDetected: false,
    ...overrides,
  };
}

describe('Weekly Practice Streak Engine', () => {
  test('counts multiple attempts on the same day as 1 practice day and uses Mon-Sun weeks', () => {
    // Friday Dec 25, 2026 (Week of Mon Dec 21 - Sun Dec 27)
    const now = new Date('2026-12-25T12:00:00Z');
    const streak = evaluateWeeklyStreak({
      validAttemptDates: [
        new Date('2026-12-21T09:00:00Z'), // Mon
        new Date('2026-12-21T15:00:00Z'), // Mon again -> still 1 day
      ],
      weeklyGoalDays: 2,
      isPausedForHoliday: false,
      pausedWeekKeys: [],
      previousLongestStreakWeeks: 0,
      now,
    });

    assert.equal(streak.currentWeekDaysPracticed, 1);
    assert.equal(streak.currentWeekGoalMet, false);
    // Week is still in progress (Fri), so not missed yet
    assert.equal(streak.currentStreakWeeks, 0);
    assert.equal(streak.currentWeekCalendar.length, 7);
    assert.equal(streak.currentWeekCalendar[0]?.dayLabel, 'Mon');
    assert.equal(streak.currentWeekCalendar[0]?.practiced, true);
    assert.equal(streak.currentWeekCalendar[6]?.dayLabel, 'Sun');
  });

  test('in-progress week does not break an active prior-week streak, and reaches Bronze/Silver/Gold', () => {
    // Now is Wednesday Dec 23, 2026 (0 attempts this week so far, 4 consecutive prior weeks met!)
    const now = new Date('2026-12-23T10:00:00Z');
    const dates: Date[] = [];
    // Weeks starting Nov 23, Nov 30, Dec 7, Dec 14 (4 consecutive weeks with 2 days each)
    for (const monDay of ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']) {
      const d1 = new Date(`${monDay}T09:00:00Z`);
      const d2 = new Date(d1.getTime() + 2 * 86400_000);
      dates.push(d1, d2);
    }

    const streak = evaluateWeeklyStreak({
      validAttemptDates: dates,
      weeklyGoalDays: 2,
      isPausedForHoliday: false,
      pausedWeekKeys: [],
      previousLongestStreakWeeks: 0,
      now,
    });

    assert.equal(streak.currentStreakWeeks, 4);
    assert.equal(streak.longestStreakWeeks, 4);
    assert.equal(streak.streakLevel, 'Silver');
  });

  test('resets current streak after missed scheduled week, preserves longest streak, and detects Comeback Star', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    // Met weeks: Nov 23, Nov 30 (2-week streak). Missed week: Dec 7. Returned: Dec 14 & Dec 21!
    const dates = [
      new Date('2026-11-23T09:00:00Z'),
      new Date('2026-11-25T09:00:00Z'),
      new Date('2026-11-30T09:00:00Z'),
      new Date('2026-12-02T09:00:00Z'),
      // Dec 7 missed!
      new Date('2026-12-14T09:00:00Z'),
      new Date('2026-12-16T09:00:00Z'),
      new Date('2026-12-21T09:00:00Z'),
    ];

    const streak = evaluateWeeklyStreak({
      validAttemptDates: dates,
      weeklyGoalDays: 2,
      isPausedForHoliday: false,
      pausedWeekKeys: [],
      previousLongestStreakWeeks: 5, // Previously retained longest streak
      now,
    });

    assert.equal(streak.currentStreakWeeks, 1); // Only Dec 14 met so far (Dec 21 in progress)
    assert.equal(streak.longestStreakWeeks, 5); // Permanently retained!
    assert.equal(streak.streakLevel, 'Bronze');
    assert.equal(streak.comebackDetected, true);
  });

  test('holiday-paused weeks neither break nor increment streak', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    // Met Nov 30, paused Dec 7, met Dec 14 -> 2-week continuous streak!
    const streak = evaluateWeeklyStreak({
      validAttemptDates: [
        new Date('2026-11-30T09:00:00Z'),
        new Date('2026-12-02T09:00:00Z'),
        new Date('2026-12-14T09:00:00Z'),
        new Date('2026-12-16T09:00:00Z'),
      ],
      weeklyGoalDays: 2,
      isPausedForHoliday: false,
      pausedWeekKeys: ['2026-12-07'],
      previousLongestStreakWeeks: 0,
      now,
    });

    assert.equal(streak.currentStreakWeeks, 2);
    assert.equal(streak.comebackDetected, false);
  });
});

describe('Badge Catalogue & Progressive Unlocking Rules', () => {
  test('unlocks Bronze before Silver and Silver before Gold without duplicates, and retains earned badges', () => {
    const existing: ExistingBadgeAward[] = [
      {
        badgeKey: 'practice_hero',
        level: 'Bronze',
        earnedAt: new Date('2026-12-01T00:00:00Z'),
      },
      {
        badgeKey: 'first_word',
        level: 'One-time',
        earnedAt: new Date('2026-12-01T00:00:00Z'),
      },
    ];

    // Student now has 52 practice attempts -> should unlock Silver & Gold for practice_hero, NOT duplicate Bronze!
    // Even if completedActivitiesCount were 0, first_word remains retained!
    const res = evaluateBadges({
      metrics: emptyMetrics({ validPracticeAttemptsCount: 52 }),
      existingAwards: existing,
    });

    const heroAwards = res.newlyUnlocked.filter((b) => b.badgeKey === 'practice_hero');
    assert.deepEqual(
      heroAwards.map((a) => a.level),
      ['Silver', 'Gold'],
    );
    assert.equal(
      res.catalogueStatus.find((b) => b.key === 'first_word')?.highestEarnedLevel,
      'One-time',
    );
  });

  test('unlocks Superstar upon collecting 10 different badge achievements', () => {
    const res = evaluateBadges({
      metrics: emptyMetrics({
        completedActivitiesCount: 5,       // first_word, activity_finisher (Bronze)
        validSubmittedAttemptsCount: 1,    // brave_speaker
        distinctReferenceAudioActivities: 3, // star_listener (Bronze)
        learningSessionsCount: 5,          // happy_learner (Bronze)
        validPracticeAttemptsCount: 10,    // practice_hero (Bronze)
        distinctPracticeDays: 3,           // steady_steps (Bronze)
        retriedTargetWordsAfterFeedback: 1,// never_give_up (Bronze)
        distinctPractisedWords: 5,         // sound_detective (Bronze)
        distinctCompletedCategories: 2,    // learning_explorer (Bronze)
      }),
      existingAwards: [],
    });

    const keys = new Set(res.newlyUnlocked.map((b) => b.badgeKey));
    assert.ok(keys.has('superstar'), 'Expected Superstar badge to unlock at 10 distinct badges');
    assert.equal(res.earnedBadgesCount, 11);
  });
});
