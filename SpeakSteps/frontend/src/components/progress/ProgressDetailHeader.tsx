import { ArrowLeft, CheckCircle2, Clock, RefreshCw, Target, TrendingUp } from 'lucide-react';
import type {
  ActivityCompletionStatus,
  DateRangePreset,
  ImprovementLabel,
} from '../../lib/progressApi.ts';

export const DATE_RANGE_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: '3m', label: 'Last 3 Months' },
  { value: 'all', label: 'All Time' },
  { value: 'custom', label: 'Custom Date Range' },
];

export function ImprovementBadge({ label }: { label: ImprovementLabel }) {
  if (label === 'Improving') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-headline font-bold text-xs whitespace-nowrap">
        <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Improving</span>
      </span>
    );
  }
  if (label === 'Consistent') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container font-headline font-bold text-xs whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Consistent</span>
      </span>
    );
  }
  if (label === 'Needs More Practice') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-headline font-bold text-xs whitespace-nowrap">
        <Target className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Needs More Practice</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-headline font-bold text-xs whitespace-nowrap">
      <span>Not Yet Assessed</span>
    </span>
  );
}

export function ActivityStatusBadge({ status }: { status: ActivityCompletionStatus }) {
  if (status === 'Completed') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-headline font-bold text-xs whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Completed</span>
      </span>
    );
  }
  if (status === 'In Progress') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-xs whitespace-nowrap">
        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
        <span>In Progress</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-headline font-bold text-xs whitespace-nowrap">
      <span>Not Started</span>
    </span>
  );
}

interface ProgressDetailHeaderProps {
  title: string;
  studentName: string;
  rangePreset: DateRangePreset;
  customStartDate: string;
  customEndDate: string;
  customRangeError: string | null;
  isRefreshing: boolean;
  onBack: () => void;
  onChangeRangePreset: (preset: DateRangePreset) => void;
  onChangeCustomStartDate: (val: string) => void;
  onChangeCustomEndDate: (val: string) => void;
  onClearCustomDates: () => void;
  onRefresh: () => void;
}

export function ProgressDetailHeader({
  title,
  studentName,
  rangePreset,
  customStartDate,
  customEndDate,
  customRangeError,
  isRefreshing,
  onBack,
  onChangeRangePreset,
  onChangeCustomStartDate,
  onChangeCustomEndDate,
  onClearCustomDates,
  onRefresh,
}: ProgressDetailHeaderProps) {
  return (
    <section
      aria-label={`${title} navigation and filters`}
      className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Student Progress</span>
        </button>

        <div className="flex items-center gap-3">
          <span className="font-headline font-bold text-sm text-on-surface">
            {studentName}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing || Boolean(customRangeError)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-3 border-t border-outline-variant/60">
        <h2 className="font-headline font-bold text-2xl text-on-surface">{title}</h2>

        <div className="flex flex-wrap items-center gap-1.5">
          {DATE_RANGE_OPTIONS.map((opt) => {
            const active = rangePreset === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeRangePreset(opt.value)}
                className={`min-h-[36px] px-3 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
                  active
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {rangePreset === 'custom' ? (
        <div className="pt-3 border-t border-outline-variant/60 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-body text-xs font-semibold text-on-surface-variant">
              Start Date
            </span>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => onChangeCustomStartDate(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-body text-xs font-semibold text-on-surface-variant">
              End Date
            </span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => onChangeCustomEndDate(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl border border-outline-variant text-sm bg-surface-container-lowest"
            />
          </label>
          {customStartDate || customEndDate ? (
            <button
              type="button"
              onClick={onClearCustomDates}
              className="min-h-[38px] px-4 rounded-full bg-surface-container-low text-on-surface-variant font-headline font-bold text-xs hover:text-on-surface cursor-pointer"
            >
              Clear Dates
            </button>
          ) : null}
          {customRangeError ? (
            <p role="alert" className="font-body text-xs text-error font-semibold">
              {customRangeError}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
