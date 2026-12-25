import { useId, useState } from 'react';
import { LineChart } from 'lucide-react';
import {
  formatDateTime,
  formatShortDate,
  type AccuracyTrendPointDto,
} from '../../lib/progressApi.ts';

interface PronunciationTrendChartProps {
  points: AccuracyTrendPointDto[];
  periodLabel: string;
}

export function PronunciationTrendChart({
  points,
  periodLabel,
}: PronunciationTrendChartProps) {
  const gradientId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="py-10 px-6 rounded-2xl bg-surface-container-low border border-dashed border-outline-variant text-center flex flex-col items-center justify-center gap-3">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-lowest text-on-surface-variant">
          <LineChart className="w-6 h-6" aria-hidden="true" />
        </span>
        <div className="max-w-md flex flex-col gap-1">
          <p className="font-headline font-bold text-base text-on-surface">
            No valid assessment results yet
          </p>
          <p className="font-body text-sm text-on-surface-variant">
            Pronunciation accuracy analytics will appear here once the student completes an
            AI-assessed pronunciation attempt during {periodLabel.toLowerCase()}.
          </p>
        </div>
      </div>
    );
  }

  // SVG coordinate system
  const width = 760;
  const height = 270;
  const padLeft = 52;
  const padRight = 28;
  const padTop = 24;
  const padBottom = 46;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const getX = (idx: number): number => {
    if (points.length === 1) {
      return padLeft + plotWidth / 2;
    }
    return padLeft + (idx / (points.length - 1)) * plotWidth;
  };

  const getY = (score: number): number => {
    const clamped = Math.max(0, Math.min(100, score));
    return padTop + plotHeight - (clamped / 100) * plotHeight;
  };

  const coords = points.map((pt, idx) => ({
    x: getX(idx),
    y: getY(pt.accuracyScore),
    point: pt,
  }));

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  const areaPath =
    coords.length > 1
      ? `M ${coords[0]!.x.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1]!.x.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} Z`
      : '';

  const yTicks = [0, 25, 50, 75, 100];
  const labelStride = Math.max(1, Math.ceil(points.length / 7));

  const activeEntry = activeIndex !== null ? coords[activeIndex] ?? null : coords[coords.length - 1] ?? null;

  return (
    <div className="flex flex-col gap-4">
      {/* Selected / Latest Data Point Tooltip Banner */}
      {activeEntry ? (
        <div
          aria-live="polite"
          className="rounded-2xl bg-surface-container-low px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs">
              Attempt #{activeEntry.point.sequence}
            </span>
            <span className="font-headline font-bold text-on-surface">
              &ldquo;{activeEntry.point.targetWord}&rdquo;
            </span>
            <span className="text-on-surface-variant">·</span>
            <span className="text-on-surface-variant">{activeEntry.point.activityName}</span>
            <span className="text-on-surface-variant">·</span>
            <span className="text-xs text-on-surface-variant">
              {formatDateTime(activeEntry.point.attemptedAt)}
            </span>
          </div>
          <div className="font-headline font-bold text-base text-primary tabular-nums">
            Accuracy: {activeEntry.point.accuracyScore}%
          </div>
        </div>
      ) : null}

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Pronunciation accuracy trend chart across ${points.length} assessed attempts`}
          className="w-full min-w-[500px] h-auto select-none"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Y-Axis Gridlines & Labels (0-100%) */}
          {yTicks.map((tick) => {
            const y = getY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--color-outline-variant)"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth={tick === 0 ? 1.5 : 1}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--color-on-surface-variant)"
                  fontSize="11"
                  fontFamily="var(--font-mono)"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Area Fill */}
          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}

          {/* Trend Line */}
          {coords.length > 1 ? (
            <polyline
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polylinePoints}
            />
          ) : null}

          {/* Data Points & X-Axis Labels */}
          {coords.map((c, idx) => {
            const isSelected =
              activeIndex === idx || (activeIndex === null && idx === coords.length - 1);
            const showXLabel =
              idx === 0 || idx === coords.length - 1 || idx % labelStride === 0;

            return (
              <g key={c.point.attemptId}>
                {showXLabel ? (
                  <text
                    x={c.x}
                    y={height - 14}
                    textAnchor="middle"
                    fill="var(--color-on-surface-variant)"
                    fontSize="11"
                    fontFamily="var(--font-body)"
                  >
                    {formatShortDate(c.point.attemptedAt)}
                  </text>
                ) : null}

                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? 7 : 5}
                  fill={isSelected ? 'var(--color-primary)' : 'var(--color-surface-container-lowest)'}
                  stroke="var(--color-primary)"
                  strokeWidth="2.5"
                  tabIndex={0}
                  role="button"
                  aria-label={`Attempt ${c.point.sequence}: ${c.point.targetWord}, accuracy ${c.point.accuracyScore}% on ${formatDateTime(c.point.attemptedAt)}`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => setActiveIndex(idx)}
                >
                  <title>
                    {`${c.point.targetWord} — ${c.point.accuracyScore}% (${formatDateTime(c.point.attemptedAt)})`}
                  </title>
                </circle>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
