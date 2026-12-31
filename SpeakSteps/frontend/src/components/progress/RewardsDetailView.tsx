import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, Plus, Sparkles, Star, Target, Trash2 } from 'lucide-react';
import {
  deleteStudentWordGoal,
  fetchStaffStudentRewards,
  recordStudentGoalAchievement,
  saveStudentWordGoal,
  updateStudentStreakSettings,
  type StudentRewardsOverviewDto,
} from '../../lib/rewardsApi.ts';
import { formatDateTime, type RewardsDetailDto } from '../../lib/progressApi.ts';
import {
  BadgeCatalogueSection,
  WeeklyPracticeStreakCard,
} from '../rewards/StreakAndBadgeCatalogue.tsx';

interface RewardsDetailViewProps {
  studentId: string;
  token: string;
  rewardsDetail: RewardsDetailDto;
  periodLabel: string;
  refreshTrigger: number;
}

export function RewardsDetailView({
  studentId,
  token,
  rewardsDetail,
  periodLabel,
  refreshTrigger,
}: RewardsDetailViewProps) {
  const [rewardsOverview, setRewardsOverview] = useState<StudentRewardsOverviewDto | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Teacher Individual Word Goal Form (Voice Champion)
  const [wordInput, setWordInput] = useState('');
  const [targetAccInput, setTargetAccInput] = useState('75');

  const loadRewardsOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStaffStudentRewards(studentId, token);
      setRewardsOverview(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load badges and streak details.';
      // Streak/goal overview endpoint is optional; fall back silently to rewardsDetail on 404.
      if (!msg.includes('(404)')) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [studentId, token]);

  useEffect(() => {
    void loadRewardsOverview();
  }, [loadRewardsOverview, refreshTrigger]);

  const handleUpdateGoalDays = async (days: number) => {
    setSaving(true);
    try {
      const updated = await updateStudentStreakSettings(
        studentId,
        { weeklyGoalDays: days },
        token,
      );
      setRewardsOverview(updated);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleHoliday = async (paused: boolean) => {
    setSaving(true);
    try {
      const updated = await updateStudentStreakSettings(
        studentId,
        { isPausedForHoliday: paused },
        token,
      );
      setRewardsOverview(updated);
    } finally {
      setSaving(false);
    }
  };

  const handleAddWordGoal = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = wordInput.trim();
    const acc = Number(targetAccInput);
    if (!trimmed || !Number.isInteger(acc) || acc < 1 || acc > 100) return;
    setSaving(true);
    try {
      const updated = await saveStudentWordGoal(
        studentId,
        { targetWord: trimmed, targetAccuracy: acc },
        token,
      );
      setRewardsOverview(updated);
      setWordInput('');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWordGoal = async (goalId: string) => {
    setSaving(true);
    try {
      const updated = await deleteStudentWordGoal(studentId, goalId, token);
      setRewardsOverview(updated);
    } finally {
      setSaving(false);
    }
  };

  const handleRecordGoalAchievement = async (
    kind: 'LEARNING_GOAL_ACHIEVED' | 'LEARNING_PLAN_COMPLETED',
  ) => {
    setSaving(true);
    try {
      const updated = await recordStudentGoalAchievement(studentId, { kind }, token);
      setRewardsOverview(updated);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Rewards Summary Cards */}
      <section
        aria-label="Rewards summary metrics"
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Total Stars Earned
            </span>
            <strong className="font-headline font-bold text-3xl text-on-surface tabular-nums">
              {rewardsDetail.totalStars}
            </strong>
          </div>
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-warning-container text-warning shrink-0">
            <Star className="w-5 h-5 fill-current" aria-hidden="true" />
          </span>
        </div>

        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Badges Earned
            </span>
            <strong className="font-headline font-bold text-3xl text-on-surface tabular-nums">
              {rewardsOverview?.earnedBadgesCount ?? rewardsDetail.earnedBadges.length}
            </strong>
          </div>
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-secondary-container text-secondary shrink-0">
            <Award className="w-5 h-5" aria-hidden="true" />
          </span>
        </div>

        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <span className="font-body text-xs text-on-surface-variant block">
              Earned in {periodLabel}
            </span>
            <strong className="font-headline font-bold text-3xl text-primary tabular-nums">
              +{rewardsDetail.periodStarsEarned}{' '}
              {rewardsDetail.periodStarsEarned === 1 ? 'Star' : 'Stars'}
            </strong>
          </div>
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-primary-container text-primary shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </span>
        </div>
      </section>

      {error ? (
        <div role="alert" className="p-4 rounded-2xl bg-error-container/70 text-on-error-container text-sm">
          {error}
        </div>
      ) : null}

      {/* Weekly Practice Streak (Separate from Ordinary Badges) */}
      {rewardsOverview ? (
        <WeeklyPracticeStreakCard
          streak={rewardsOverview.streak}
          canConfigure
          savingConfig={saving}
          onUpdateGoalDays={handleUpdateGoalDays}
          onToggleHolidayPause={handleToggleHoliday}
        />
      ) : loading ? (
        <div className="bg-surface-container-lowest rounded-3xl p-8 text-center text-sm text-on-surface-variant">
          Loading weekly streak and badge catalogue...
        </div>
      ) : null}

      {/* Individual Pronunciation & Learning Goals (Voice Champion / Goal Getter / Learning Champion) */}
      {rewardsOverview ? (
        <section
          aria-label="Individual pronunciation and learning goals"
          className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Target className="w-5 h-5 text-primary" aria-hidden="true" />
              <h3 className="font-headline font-bold text-lg text-on-surface">
                Individual Pronunciation &amp; Learning Goals
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRecordGoalAchievement('LEARNING_GOAL_ACHIEVED')}
                className="min-h-[34px] px-3.5 rounded-full bg-surface-container-low hover:bg-primary-container font-headline font-bold text-xs text-on-surface cursor-pointer"
              >
                + Record Learning Goal Achieved
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRecordGoalAchievement('LEARNING_PLAN_COMPLETED')}
                className="min-h-[34px] px-3.5 rounded-full bg-surface-container-low hover:bg-primary-container font-headline font-bold text-xs text-on-surface cursor-pointer"
              >
                + Record Learning Plan Completed
              </button>
            </div>
          </div>

          <form onSubmit={handleAddWordGoal} className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                Target Word (Voice Champion)
              </span>
              <input
                type="text"
                required
                value={wordInput}
                onChange={(e) => setWordInput(e.target.value)}
                placeholder="e.g. School"
                className="min-h-[40px] px-3.5 rounded-xl border border-outline-variant text-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-body text-xs font-semibold text-on-surface-variant">
                Target Accuracy (%)
              </span>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={targetAccInput}
                onChange={(e) => setTargetAccInput(e.target.value)}
                className="min-h-[40px] w-28 px-3.5 rounded-xl border border-outline-variant text-sm tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-full bg-primary text-on-primary font-headline font-bold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Set Word Goal</span>
            </button>
          </form>

          {rewardsOverview.wordGoals.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {rewardsOverview.wordGoals.map((wg) => (
                <div
                  key={wg.id}
                  className="rounded-2xl bg-surface-container-low/75 p-3.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-headline font-bold text-sm text-on-surface">
                      {wg.targetWord}{' '}
                      <span className="font-mono text-xs text-primary">
                        ≥ {wg.targetAccuracy}%
                      </span>
                    </p>
                    <p className="font-body text-xs text-on-surface-variant">
                      {wg.achieved ? 'Achieved' : 'In progress'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeleteWordGoal(wg.id)}
                    aria-label={`Remove word goal for ${wg.targetWord}`}
                    className="p-2 rounded-full text-on-surface-variant hover:text-error cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Full SpeakSteps Badge Catalogue */}
      {rewardsOverview ? (
        <BadgeCatalogueSection catalogue={rewardsOverview.badgeCatalogue} />
      ) : null}

      {/* Reward Transactions History */}
      <section
        aria-label="Reward transactions"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <h3 className="font-headline font-bold text-lg text-on-surface">
          Reward History ({periodLabel})
        </h3>

        {rewardsDetail.transactions.length === 0 ? (
          <div className="py-8 px-6 rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant">
            No star rewards recorded during {periodLabel.toLowerCase()}.
          </div>
        ) : (
          <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Reward Activity
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Date &amp; Time
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                    Stars Earned
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {rewardsDetail.transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-surface-container-low/50">
                    <td className="px-5 py-3.5">
                      <p className="font-headline font-bold text-sm text-on-surface">
                        {tx.label}
                      </p>
                      {tx.activityName ? (
                        <p className="font-body text-xs text-on-surface-variant">
                          Activity: {tx.activityName}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 font-body text-xs text-on-surface-variant whitespace-nowrap">
                      {formatDateTime(tx.awardedAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-headline font-bold text-sm text-warning tabular-nums whitespace-nowrap">
                      +{tx.starsEarned} {tx.starsEarned === 1 ? 'Star' : 'Stars'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
