import { useEffect, useState } from 'react';
import { CalendarDays, CloudOff, Mic } from 'lucide-react';
import { lessonApi, type StudentAssignedPlan } from './lessonApi.ts';

interface Props {
  token: string;
  studentId: string;
}

const dueText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null;

export function StudentLessonPlanView({ token, studentId }: Props) {
  const [plans, setPlans] = useState<StudentAssignedPlan[] | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    lessonApi
      .loadAssigned(studentId, token)
      .then((r) => {
        if (!active) return;
        setPlans(r.data);
        setFromCache(r.source === 'cache');
      })
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [studentId, token]);

  if (!plans) {
    return <p role="status" className="font-body text-lg text-on-surface-variant">{error ?? 'Loading your lesson plan…'}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {fromCache ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-outline-variant bg-surface-container-low px-5 py-3 font-headline font-semibold text-sm">
          <CloudOff className="w-5 h-5 text-warning" aria-hidden="true" /> Offline — showing your saved lesson plan.
        </p>
      ) : null}

      {plans.length === 0 ? (
        <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center">
          <p className="font-headline font-semibold text-lg">No lesson plan yet</p>
          <p className="font-body text-on-surface-variant">Your teacher will give you one soon.</p>
        </div>
      ) : null}

      {plans.map((a) => (
        <article key={a.assignmentId} className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4 shadow-sm">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-headline font-extrabold text-2xl text-on-surface">{a.plan.title}</h3>
              {a.plan.description ? <p className="font-body text-base text-on-surface-variant">{a.plan.description}</p> : null}
            </div>
            {dueText(a.dueDate) ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-tertiary-container text-on-tertiary-container px-4 py-2 font-headline font-bold text-sm">
                <CalendarDays className="w-4 h-4" aria-hidden="true" /> Due {dueText(a.dueDate)}
              </span>
            ) : null}
          </header>

          {a.plan.goals ? (
            <p className="rounded-2xl bg-primary-container text-on-primary-container px-5 py-3 font-body text-base">
              <strong className="font-headline">Goal: </strong>{a.plan.goals}
            </p>
          ) : null}

          <ol className="flex flex-col gap-3">
            {(a.plan.activities ?? []).map((act, i) => (
              <li key={act.id} className="flex items-center gap-4 rounded-2xl border border-outline-variant bg-surface-container-low px-5 py-4 a11y-target">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary text-on-primary font-headline font-extrabold shrink-0">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-headline font-bold text-lg">{act.title}</p>
                  {act.targetWords.length > 0 ? (
                    <p className="font-body text-sm text-on-surface-variant">Words: {act.targetWords.join(', ')}</p>
                  ) : null}
                </div>
                <Mic className="w-6 h-6 text-secondary shrink-0" aria-hidden="true" />
              </li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}
