import { useCallback, useEffect, useState } from 'react';
import { Award, CloudOff, FlaskConical, Lock, Star } from 'lucide-react';
import { useAccessibility } from '../accessibility/AccessibilityProvider.tsx';
import { rewardsApi, type RewardSummary } from './rewardsApi.ts';

interface Props {
  token: string;
  studentId: string;
  /** Lets the dashboard header update its star count after an award. */
  onTotalsChange?: (stars: number, badges: string[]) => void;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function StudentRewardsView({ token, studentId, onTotalsChange }: Props) {
  const { playTone } = useAccessibility();
  const [summary, setSummary] = useState<RewardSummary | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await rewardsApi.loadSummary(studentId, token);
      setSummary(r.data);
      setFromCache(r.source === 'cache');
      setError(null);
      if (r.source === 'network') {
        onTotalsChange?.(
          r.data.stars,
          r.data.earnedBadges.map((b) => b.name),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load rewards.');
    }
  }, [onTotalsChange, studentId, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const simulate = async () => {
    setBusy(true);
    playTone('success');
    try {
      const res = await rewardsApi.award(token, {
        activityRef: 'dev-simulated-activity',
        activityTitle: 'Test activity (simulated)',
      });
      setCelebrate(
        res.newBadges.length > 0
          ? `+${res.transaction.points} stars! New badge: ${res.newBadges.join(', ')}`
          : `+${res.transaction.points} stars! Great job!`,
      );
      onTotalsChange?.(res.stars, res.badges);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not award stars right now.');
    } finally {
      setBusy(false);
    }
  };

  if (!summary) {
    return (
      <p className="font-body text-lg text-on-surface-variant" role="status">
        {error ?? 'Loading your rewards…'}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {fromCache ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-outline-variant bg-surface-container-low px-5 py-3 font-headline font-semibold text-sm">
          <CloudOff className="w-5 h-5 text-warning" aria-hidden="true" /> Offline — showing your saved rewards.
        </p>
      ) : null}
      {error ? <p role="alert" className="text-error font-body">{error}</p> : null}

      <section className="grid grid-cols-2 gap-4" aria-label="Totals">
        <div className="bg-warning-container text-on-warning-container rounded-3xl p-6 flex items-center gap-4">
          <Star className="w-12 h-12 fill-current" aria-hidden="true" />
          <div>
            <p className="font-headline font-extrabold text-4xl tabular-nums" data-testid="stars">{summary.stars}</p>
            <p className="font-headline font-bold">Stars</p>
          </div>
        </div>
        <div className="bg-secondary-container text-on-secondary-container rounded-3xl p-6 flex items-center gap-4">
          <Award className="w-12 h-12" aria-hidden="true" />
          <div>
            <p className="font-headline font-extrabold text-4xl tabular-nums">{summary.earnedBadges.length}</p>
            <p className="font-headline font-bold">Badges</p>
          </div>
        </div>
      </section>

      {celebrate ? (
        <p role="status" className="rounded-3xl bg-success-container text-on-success-container px-6 py-4 font-headline font-bold text-xl">
          🎉 {celebrate}
        </p>
      ) : null}

      <section aria-labelledby="badges-h" className="flex flex-col gap-3">
        <h3 id="badges-h" className="font-headline font-bold text-xl">My badges</h3>
        {summary.earnedBadges.length === 0 ? (
          <p className="font-body text-on-surface-variant">Finish an activity to win your first badge!</p>
        ) : null}
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {summary.earnedBadges.map((b) => (
            <li key={b.name} className="flex items-center gap-4 rounded-3xl border-2 border-primary bg-primary-container px-5 py-4">
              <Award className="w-9 h-9 text-primary shrink-0" aria-hidden="true" />
              <div>
                <p className="font-headline font-bold text-lg text-on-primary-container">{b.name}</p>
                <p className="font-body text-sm text-on-primary-container">{b.description}</p>
              </div>
            </li>
          ))}
          {summary.lockedBadges.map((b) => (
            <li key={b.name} className="flex items-center gap-4 rounded-3xl border-2 border-dashed border-outline-variant bg-surface-container-low px-5 py-4">
              <Lock className="w-8 h-8 text-on-surface-variant shrink-0" aria-hidden="true" />
              <div>
                <p className="font-headline font-bold text-lg text-on-surface-variant">{b.name}</p>
                <p className="font-body text-sm text-on-surface-variant">{b.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="history-h" className="flex flex-col gap-3">
        <h3 id="history-h" className="font-headline font-bold text-xl">Recent rewards</h3>
        {summary.recent.length === 0 ? (
          <p className="font-body text-on-surface-variant">No rewards yet. Every activity you finish earns {summary.pointsPerActivity} stars.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {summary.recent.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-3">
                <div className="min-w-0">
                  <p className="font-headline font-bold truncate">{t.activityTitle || t.reason}</p>
                  <p className="font-body text-sm text-on-surface-variant">
                    {when(t.createdAt)}
                    {t.badgeAwarded ? ` · Badge: ${t.badgeAwarded}` : ''}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-headline font-extrabold text-lg text-warning tabular-nums shrink-0">
                  +{t.points} <Star className="w-5 h-5 fill-current" aria-hidden="true" />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-3xl border-2 border-dashed border-outline p-5 flex flex-col gap-3" aria-label="Developer test">
        <p className="flex items-center gap-2 font-headline font-bold text-sm text-on-surface-variant">
          <FlaskConical className="w-4 h-4" aria-hidden="true" /> Developer test (until recording &amp; assessment is available)
        </p>
        <button
          type="button"
          onClick={simulate}
          disabled={busy || fromCache}
          className="a11y-target self-start rounded-full bg-primary text-on-primary px-7 font-headline font-bold text-base cursor-pointer disabled:opacity-60 focus-visible:outline-4 focus-visible:outline-primary"
        >
          {busy ? 'Awarding…' : 'Simulate completing an activity'}
        </button>
      </section>
    </div>
  );
}
