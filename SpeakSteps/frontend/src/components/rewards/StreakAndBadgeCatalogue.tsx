import { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Flame,
  Lock,
  PauseCircle,
  PlayCircle,
  Trophy,
} from 'lucide-react';
import {
  type BadgeCategoryKey,
  type BadgeEvaluationItem,
  type BadgeLevel,
  type StreakLevel,
  type WeeklyStreakOverviewDto,
} from '../../lib/rewardsApi.ts';
import { formatDateTime } from '../../lib/progressApi.ts';

function levelChipClasses(level: BadgeLevel | null, earned: boolean): string {
  if (!earned || !level) {
    return 'bg-surface-container-high text-on-surface-variant';
  }
  if (level === 'Gold') {
    return 'bg-warning-container text-on-warning-container';
  }
  if (level === 'Silver') {
    return 'bg-tertiary-container text-on-tertiary-container';
  }
  if (level === 'Bronze') {
    return 'bg-secondary-container text-on-secondary-container';
  }
  return 'bg-success-container text-on-success-container';
}

function streakBadgeLabel(level: StreakLevel): string {
  if (level === 'Gold') return 'Gold – Practice Champion';
  if (level === 'Silver') return 'Silver – Steady Learner';
  if (level === 'Bronze') return 'Bronze – Getting Started';
  return 'Building First Week';
}

interface WeeklyPracticeStreakCardProps {
  streak: WeeklyStreakOverviewDto;
  canConfigure?: boolean;
  savingConfig?: boolean;
  onUpdateGoalDays?: (days: number) => void;
  onToggleHolidayPause?: (paused: boolean) => void;
}

export function WeeklyPracticeStreakCard({
  streak,
  canConfigure = false,
  savingConfig = false,
  onUpdateGoalDays,
  onToggleHolidayPause,
}: WeeklyPracticeStreakCardProps) {
  return (
    <section
      aria-label="Weekly practice streak"
      className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-warning-container text-warning shrink-0">
            <Flame className="w-6 h-6" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-headline font-bold text-lg text-on-surface">
              Weekly Practice Streak
            </h3>
            <span
              className={`inline-flex items-center gap-1 mt-1 px-2.5 py-0.5 rounded-full font-headline font-bold text-xs ${
                streak.streakLevel === 'None'
                  ? 'bg-surface-container-high text-on-surface-variant'
                  : levelChipClasses(streak.streakLevel, true)
              }`}
            >
              {streakBadgeLabel(streak.streakLevel)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-right">
            <span className="font-body text-xs text-on-surface-variant block">
              Current Streak
            </span>
            <strong className="font-headline font-extrabold text-2xl text-primary tabular-nums">
              {streak.currentStreakWeeks}{' '}
              {streak.currentStreakWeeks === 1 ? 'week' : 'weeks'}
            </strong>
          </div>
          <div className="text-right">
            <span className="font-body text-xs text-on-surface-variant block">
              Longest Streak
            </span>
            <strong className="font-headline font-extrabold text-2xl text-on-surface tabular-nums">
              {streak.longestStreakWeeks}{' '}
              {streak.longestStreakWeeks === 1 ? 'week' : 'weeks'}
            </strong>
          </div>
        </div>
      </div>

      {/* Holiday Pause Banner */}
      {streak.isPausedForHoliday ? (
        <div className="rounded-2xl bg-tertiary-container/60 px-4 py-2.5 flex items-center gap-2 text-xs font-headline font-semibold text-on-tertiary-container">
          <PauseCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Streak schedule paused for holidays — active streak is protected.</span>
        </div>
      ) : null}

      {/* Monday-to-Sunday Current Week Calendar */}
      <div className="rounded-2xl bg-surface-container-low/80 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-headline font-bold text-on-surface">
            This Week (Monday – Sunday)
          </span>
          <span className="font-headline font-bold text-primary tabular-nums">
            {streak.currentWeekDaysPracticed} / {streak.weeklyGoalDays} practice days
            {streak.currentWeekGoalMet ? ' · Weekly goal achieved!' : ''}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-2">
          {streak.currentWeekCalendar.map((day) => (
            <div
              key={day.dateKey}
              className={`rounded-2xl py-2.5 px-1 flex flex-col items-center justify-center gap-1.5 text-center ${
                day.practiced
                  ? 'bg-success-container text-on-success-container'
                  : day.isToday
                    ? 'bg-primary-container/70 text-on-primary-container'
                    : 'bg-surface-container-lowest text-on-surface-variant'
              }`}
            >
              <span className="font-headline font-bold text-xs">{day.dayLabel}</span>
              {day.practiced ? (
                <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
              ) : (
                <span className="w-4 h-4 rounded-full bg-surface-container-high inline-block" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Streak Milestones (1w Bronze, 4w Silver, 8w Gold) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {streak.streakLevels.map((lvl) => {
          const achieved = streak.longestStreakWeeks >= lvl.weeksRequired;
          return (
            <div
              key={lvl.level}
              className={`rounded-2xl p-3.5 flex items-center gap-3 ${
                achieved ? 'bg-surface-container-low' : 'bg-surface-container-low/45 opacity-80'
              }`}
            >
              <span
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full shrink-0 ${levelChipClasses(
                  lvl.level,
                  achieved,
                )}`}
              >
                <Trophy className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-headline font-bold text-xs text-on-surface truncate">
                  {lvl.title}
                </p>
                <p className="font-body text-[11px] text-on-surface-variant">
                  {lvl.weeksRequired} consecutive {lvl.weeksRequired === 1 ? 'week' : 'weeks'}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Teacher Controls: Weekly Goal (1-5 days/week) & Holiday Pause */}
      {canConfigure && onUpdateGoalDays && onToggleHolidayPause ? (
        <div className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-body text-xs font-semibold text-on-surface-variant">
              Weekly Goal (days/week):
            </span>
            {[1, 2, 3, 4, 5].map((days) => (
              <button
                key={days}
                type="button"
                disabled={savingConfig}
                onClick={() => onUpdateGoalDays(days)}
                className={`w-8 h-8 rounded-full font-headline font-bold text-xs transition-colors cursor-pointer ${
                  streak.weeklyGoalDays === days
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-container'
                }`}
              >
                {days}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={savingConfig}
            onClick={() => onToggleHolidayPause(!streak.isPausedForHoliday)}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-full font-headline font-bold text-xs cursor-pointer ${
              streak.isPausedForHoliday
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-low text-on-surface hover:bg-primary-container'
            }`}
          >
            {streak.isPausedForHoliday ? (
              <>
                <PlayCircle className="w-4 h-4" aria-hidden="true" />
                <span>Resume Streak Schedule</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-4 h-4" aria-hidden="true" />
                <span>Pause for Holidays</span>
              </>
            )}
          </button>
        </div>
      ) : null}
    </section>
  );
}

const CATEGORY_TABS: Array<{ key: 'all' | BadgeCategoryKey; label: string }> = [
  { key: 'all', label: 'All Badges' },
  { key: 'first_steps', label: 'First Steps' },
  { key: 'practice_consistency', label: 'Practice & Consistency' },
  { key: 'pronunciation_exploration', label: 'Pronunciation & Words' },
  { key: 'learning_activities', label: 'Learning Activities' },
  { key: 'special', label: 'Special' },
];

export function BadgeCatalogueSection({
  catalogue,
}: {
  catalogue: BadgeEvaluationItem[];
}) {
  const [category, setCategory] = useState<'all' | BadgeCategoryKey>('all');

  const filtered = useMemo(() => {
    if (category === 'all') return catalogue;
    return catalogue.filter((b) => b.category === category);
  }, [catalogue, category]);

  const earnedCount = catalogue.filter((b) => b.highestEarnedLevel !== null).length;

  return (
    <section
      aria-label="SpeakSteps badge catalogue"
      className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            Badge Achievements
          </h3>
          <span className="px-3 py-0.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs tabular-nums">
            {earnedCount} / {catalogue.length} Unlocked
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Badge categories">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(tab.key)}
                className={`min-h-[34px] px-3 rounded-full font-headline font-bold text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((badge) => {
          const isUnlocked = badge.highestEarnedLevel !== null;
          const nextOrLastTarget =
            badge.nextTargetValue ?? badge.levels[badge.levels.length - 1]?.target ?? 1;
          const pct = Math.min(
            100,
            Math.round((badge.currentValue / Math.max(1, nextOrLastTarget)) * 100),
          );

          return (
            <article
              key={badge.key}
              className={`rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                isUnlocked
                  ? 'bg-surface-container-low/85'
                  : 'bg-surface-container-low/45 opacity-85'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center w-10 h-10 rounded-full shrink-0 ${levelChipClasses(
                      badge.highestEarnedLevel,
                      isUnlocked,
                    )}`}
                  >
                    {isUnlocked ? (
                      <Award className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Lock className="w-4 h-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-headline font-bold text-sm text-on-surface">
                      {badge.name}
                    </h4>
                    <span className="font-body text-[11px] text-on-surface-variant">
                      {badge.categoryLabel}
                    </span>
                  </div>
                </div>

                {badge.highestEarnedLevel ? (
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-headline font-bold text-[11px] shrink-0 ${levelChipClasses(
                      badge.highestEarnedLevel,
                      true,
                    )}`}
                  >
                    {badge.highestEarnedLevel}
                  </span>
                ) : null}
              </div>

              {/* Level Tiers */}
              <div className="flex flex-col gap-1.5 text-xs">
                {badge.levels.map((lvl) => (
                  <div
                    key={lvl.level}
                    className="flex items-start justify-between gap-2 text-[11px]"
                  >
                    <span
                      className={
                        lvl.earned
                          ? 'text-on-surface font-semibold'
                          : 'text-on-surface-variant'
                      }
                    >
                      <strong className="font-headline">{lvl.level}:</strong>{' '}
                      {lvl.conditionText}
                    </span>
                    {lvl.earned ? (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-success shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                ))}
              </div>

              {/* Progress toward next tier */}
              <div className="flex flex-col gap-1 pt-1">
                <div className="flex items-center justify-between text-[11px] text-on-surface-variant tabular-nums">
                  <span>
                    {badge.nextTargetLevel
                      ? `Next (${badge.nextTargetLevel}): ${badge.currentValue} / ${badge.nextTargetValue}`
                      : 'All levels unlocked'}
                  </span>
                  {badge.levels.find((l) => l.earned && l.earnedAt)?.earnedAt ? (
                    <span>
                      {formatDateTime(
                        badge.levels.find((l) => l.earned && l.earnedAt)!.earnedAt,
                      )}
                    </span>
                  ) : null}
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                  <div
                    className={`h-full rounded-full ${isUnlocked ? 'bg-success' : 'bg-primary'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
