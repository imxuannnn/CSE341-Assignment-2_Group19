import { useId } from 'react';
import { Award, Star } from 'lucide-react';
import type { AccuracyTrendPointDto } from '../../lib/progressApi.ts';

interface CompletionDonutChartProps {
  totalAssigned: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  completionRatePct: number | null;
}

export function CompletionDonutChart({
  totalAssigned,
  completed,
  inProgress,
  notStarted,
  completionRatePct,
}: CompletionDonutChartProps) {
  const size = 96;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const completedLen = totalAssigned > 0 ? (completed / totalAssigned) * circumference : 0;
  const inProgressLen = totalAssigned > 0 ? (inProgress / totalAssigned) * circumference : 0;
  const notStartedLen = totalAssigned > 0 ? (notStarted / totalAssigned) * circumference : 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative w-24 h-24 shrink-0">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={`Completion rate ${completionRatePct ?? 0}%`}
          className="-rotate-90"
        >
          {/* Base track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--color-surface-container-highest)"
            strokeWidth={strokeWidth}
          />
          {totalAssigned > 0 && notStartedLen > 0 ? (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-outline-variant)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${notStartedLen} ${circumference}`}
              strokeDashoffset={-(completedLen + inProgressLen)}
            />
          ) : null}
          {totalAssigned > 0 && inProgressLen > 0 ? (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${inProgressLen} ${circumference}`}
              strokeDashoffset={-completedLen}
              strokeLinecap="butt"
            />
          ) : null}
          {totalAssigned > 0 && completedLen > 0 ? (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-success)"
              strokeWidth={strokeWidth}
              strokeDasharray={`${completedLen} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="round"
            />
          ) : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-headline font-extrabold text-lg text-on-surface tabular-nums leading-none">
            {completionRatePct !== null ? `${completionRatePct}%` : '—'}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 text-xs min-w-0">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-success shrink-0" />
          <span className="text-on-surface-variant">
            Completed: <strong className="font-headline text-on-surface tabular-nums">{completed}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
          <span className="text-on-surface-variant">
            In Progress: <strong className="font-headline text-on-surface tabular-nums">{inProgress}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-outline-variant shrink-0" />
          <span className="text-on-surface-variant">
            Not Started: <strong className="font-headline text-on-surface tabular-nums">{notStarted}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}

interface AccuracyMiniSparklineProps {
  points: AccuracyTrendPointDto[];
}

export function AccuracyMiniSparkline({ points }: AccuracyMiniSparklineProps) {
  const gradId = useId();
  const width = 260;
  const height = 74;
  const padX = 8;
  const padTop = 8;
  const padBottom = 10;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  if (points.length === 0) {
    return (
      <div className="h-[74px] w-full rounded-2xl bg-surface-container-low flex items-center justify-center px-3">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full">
          <line
            x1={padX}
            y1={height / 2}
            x2={width - padX}
            y2={height / 2}
            stroke="var(--color-outline-variant)"
            strokeDasharray="4 4"
            strokeWidth="1.5"
          />
        </svg>
      </div>
    );
  }

  const getX = (i: number) =>
    points.length === 1 ? width / 2 : padX + (i / (points.length - 1)) * plotW;
  const getY = (score: number) => {
    const clamped = Math.max(0, Math.min(100, score));
    return padTop + plotH - (clamped / 100) * plotH;
  };

  const coords = points.map((p, i) => ({ x: getX(i), y: getY(p.accuracyScore), score: p.accuracyScore }));
  const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  return (
    <div className="h-[74px] w-full rounded-2xl bg-surface-container-low/70 px-2 py-1">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Pronunciation accuracy sparkline across ${points.length} assessments`}
        className="w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1={padX}
          y1={getY(50)}
          x2={width - padX}
          y2={getY(50)}
          stroke="var(--color-outline-variant)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {areaPath ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}
        {coords.length > 1 ? (
          <polyline
            fill="none"
            stroke="var(--color-primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePts}
          />
        ) : null}

        {coords.map((c, idx) => (
          <circle
            key={idx}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4 : 2.5}
            fill={idx === coords.length - 1 ? 'var(--color-primary)' : 'var(--color-surface-container-lowest)'}
            stroke="var(--color-primary)"
            strokeWidth="1.8"
          />
        ))}
      </svg>
    </div>
  );
}

interface RewardsMilestoneChartProps {
  totalStars: number;
  badges: string[];
}

const MILESTONES = [
  { stars: 5, badge: 'First Word' },
  { stars: 10, badge: 'Brave Speaker' },
  { stars: 15, badge: 'Star Listener' },
  { stars: 25, badge: 'Voice Champion' },
];

export function RewardsMilestoneChart({
  totalStars,
  badges,
}: RewardsMilestoneChartProps) {
  const maxStars = 25;
  const pct = Math.min(100, Math.round((totalStars / maxStars) * 100));
  const badgeSet = new Set(badges);

  return (
    <div className="flex flex-col gap-2.5 w-full">
      <div className="relative pt-1">
        <div className="w-full h-2.5 rounded-full bg-surface-container-highest overflow-hidden">
          <div
            className="h-full bg-warning rounded-full transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Milestone nodes along the 25-star track */}
        <div className="mt-2 grid grid-cols-4 gap-1">
          {MILESTONES.map((m) => {
            const unlocked = badgeSet.has(m.badge) || totalStars >= m.stars;
            return (
              <div key={m.badge} className="flex flex-col items-center text-center gap-0.5">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${
                    unlocked
                      ? 'bg-warning-container text-warning'
                      : 'bg-surface-container-low text-on-surface-variant'
                  }`}
                >
                  {unlocked ? (
                    <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Award className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </span>
                <span className="font-mono text-[10px] font-semibold text-on-surface-variant tabular-nums">
                  {m.stars}★
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
