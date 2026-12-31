import { useCallback, useEffect, useState } from 'react';
import { Award, Lock, Sparkles, Star } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { formatDateTime, type RewardsDetailDto } from '../../lib/progressApi.ts';
import type { RewardSummary } from '../../rewards/rewardsApi.ts';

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
  const [summary, setSummary] = useState<RewardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<RewardSummary>(`/api/rewards/summary/${studentId}`, {}, token);
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load badge catalogue.');
    }
  }, [studentId, token]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshTrigger]);

  const earnedBadges = summary?.earnedBadges ?? rewardsDetail.earnedBadges.map((b) => ({
    name: b.name,
    description: b.description ?? '',
  }));
  const lockedBadges = summary?.lockedBadges ?? [];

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
              {summary?.stars ?? rewardsDetail.totalStars}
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
              {earnedBadges.length}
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

      {/* Unified M3 Badge Catalogue */}
      <section
        aria-label="Student badge progress"
        className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline font-bold text-lg text-on-surface">
            Badges &amp; Milestones
          </h3>
          <span className="font-body text-xs text-on-surface-variant tabular-nums">
            {earnedBadges.length} / {earnedBadges.length + lockedBadges.length} unlocked
          </span>
        </div>

        {earnedBadges.length === 0 && lockedBadges.length === 0 ? (
          <p className="font-body text-sm text-on-surface-variant">
            No badges recorded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {earnedBadges.map((b) => (
              <div
                key={b.name}
                className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary-container/35 px-4 py-3"
              >
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary text-on-primary shrink-0">
                  <Award className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-headline font-bold text-sm text-on-surface truncate">
                    {b.name}
                  </p>
                  {b.description ? (
                    <p className="font-body text-xs text-on-surface-variant">
                      {b.description}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
            {lockedBadges.map((b) => (
              <div
                key={b.name}
                className="flex items-center gap-3 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low/60 px-4 py-3"
              >
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-surface-container-high text-on-surface-variant shrink-0">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-headline font-bold text-sm text-on-surface-variant truncate">
                    {b.name}
                  </p>
                  {b.description ? (
                    <p className="font-body text-xs text-on-surface-variant">
                      {b.description}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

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
