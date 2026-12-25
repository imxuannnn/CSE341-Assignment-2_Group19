import { useMemo, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import {
  formatDateTime,
  type ActivityCompletionOverviewDto,
  type ActivityCompletionStatus,
} from '../../lib/progressApi.ts';
import { ActivityStatusBadge } from './ProgressDetailHeader.tsx';

type ActivityStatusFilter = 'All' | ActivityCompletionStatus;

interface ActivitiesDetailViewProps {
  completion: ActivityCompletionOverviewDto;
}

export function ActivitiesDetailView({ completion }: ActivitiesDetailViewProps) {
  const [filter, setFilter] = useState<ActivityStatusFilter>('All');

  const filteredActivities = useMemo(() => {
    if (filter === 'All') return completion.activities;
    return completion.activities.filter((a) => a.status === filter);
  }, [completion.activities, filter]);

  if (completion.totalAssigned === 0) {
    return (
      <section className="bg-surface-container-lowest rounded-3xl p-10 text-center shadow-sm flex flex-col items-center gap-3">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-surface-container-low text-on-surface-variant">
          <BookOpenCheck className="w-6 h-6" aria-hidden="true" />
        </span>
        <h3 className="font-headline font-bold text-lg text-on-surface">
          No Pronunciation Activities Assigned
        </h3>
        <p className="font-body text-sm text-on-surface-variant max-w-md">
          Once learning activities or pronunciation lessons are assigned to this student&apos;s
          class, individual completion progress will appear here.
        </p>
      </section>
    );
  }

  const filterTabs: Array<{ id: ActivityStatusFilter; label: string }> = [
    { id: 'All', label: `All (${completion.totalAssigned})` },
    { id: 'Completed', label: `Completed (${completion.completed})` },
    { id: 'In Progress', label: `In Progress (${completion.inProgress})` },
    { id: 'Not Started', label: `Not Started (${completion.notStarted})` },
  ];

  return (
    <section
      aria-label="Assigned activities list"
      className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h3 className="font-headline font-bold text-lg text-on-surface">
          Assigned Learning Activities
        </h3>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Filter activities by completion status"
        >
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-4 rounded-full font-headline font-bold text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer ${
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

      <div className="w-full overflow-x-auto border border-outline-variant rounded-2xl">
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Activity Name
              </th>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Target Word
              </th>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant text-right">
                Attempts
              </th>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Last Practice Date
              </th>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Activity Progress
              </th>
              <th scope="col" className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Completion Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {filteredActivities.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center font-body text-sm text-on-surface-variant">
                  No assigned activities match the &ldquo;{filter}&rdquo; filter.
                </td>
              </tr>
            ) : (
              filteredActivities.map((act) => {
                const targetDisplay =
                  act.targetWords && act.targetWords.length > 0
                    ? act.targetWords.join(', ')
                    : act.title;
                return (
                  <tr key={act.activityId} className="hover:bg-surface-container-low/50">
                    <td className="px-5 py-4">
                      <p className="font-headline font-bold text-sm text-on-surface">
                        {act.title}
                      </p>
                      <p className="font-body text-xs text-on-surface-variant">
                        {act.category}
                        {act.difficultyLevel ? ` · ${act.difficultyLevel}` : ''}
                      </p>
                    </td>
                    <td className="px-5 py-4 font-headline font-semibold text-sm text-primary">
                      {targetDisplay}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums whitespace-nowrap">
                      <span className="font-headline font-bold text-sm text-on-surface">
                        {act.attemptsInPeriod}
                      </span>
                      {act.totalAttempts !== act.attemptsInPeriod ? (
                        <span className="block font-body text-[11px] text-on-surface-variant">
                          {act.totalAttempts} all-time
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-4 font-body text-xs text-on-surface-variant whitespace-nowrap">
                      {act.lastPracticedAt ? formatDateTime(act.lastPracticedAt) : 'Not practised yet'}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2.5 min-w-[120px]">
                        <div className="flex-1 h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              act.status === 'Completed' ? 'bg-success' : 'bg-primary'
                            }`}
                            style={{ width: `${act.progressPct}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                          {act.progressPct}%
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <ActivityStatusBadge status={act.status} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
