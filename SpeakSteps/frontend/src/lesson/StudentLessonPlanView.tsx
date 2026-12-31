import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock, CloudOff, Mic } from 'lucide-react';
import { lessonApi, type StudentAssignedPlan } from './lessonApi.ts';
import type { PracticeAttempt, StudentLessonActivity } from '../types.ts';

interface Props {
  token: string;
  studentId: string;
  attempts?: PracticeAttempt[];
  /** Every lesson the student can open; the ones outside all plans get their own section. */
  lessons?: StudentLessonActivity[];
}

const dueText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;

/** One numbered lesson with its solved / not solved status. */
function LessonItem({
  number,
  title,
  detail,
  solved,
}: {
  number: number;
  title: string;
  detail: string;
  solved: boolean;
}) {
  return (
    <li
      className={`flex items-center gap-4 rounded-2xl border-2 px-5 py-4 a11y-target ${
        solved
          ? 'border-success bg-success-container/30'
          : 'border-warning bg-warning-container/30'
      }`}
    >
      <span
        className={`inline-flex items-center justify-center w-10 h-10 rounded-full font-headline font-extrabold shrink-0 ${
          solved
            ? 'bg-success text-on-primary'
            : 'bg-warning text-on-primary'
        }`}
      >
        {number}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-headline font-bold text-lg">{title}</p>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-headline font-bold text-xs ${
              solved
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            {solved ? (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {solved ? 'Solved' : 'Not Solved'}
          </span>
        </div>
        {detail ? <p className="font-body text-sm text-on-surface-variant">{detail}</p> : null}
      </div>
      <Mic className="w-6 h-6 text-secondary shrink-0" aria-hidden="true" />
    </li>
  );
}

export function StudentLessonPlanView({ token, studentId, attempts = [], lessons = [] }: Props) {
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

  const { practisedIds, practisedWords } = useMemo(() => {
    return {
      practisedIds: new Set(attempts.map((a) => a.activityId)),
      practisedWords: new Set(attempts.map((a) => a.word.trim().toLowerCase())),
    };
  }, [attempts]);

  if (!plans) {
    return <p role="status" className="font-body text-lg text-on-surface-variant">{error ?? 'Loading your lesson plan…'}</p>;
  }

  const isSolved = (act: { id: string; title: string }) =>
    practisedIds.has(act.id) || practisedWords.has(act.title.trim().toLowerCase());

  const plannedIds = new Set(plans.flatMap((a) => (a.plan.activities ?? []).map((act) => act.id)));
  const teacherLessons = lessons.filter((lesson) => !plannedIds.has(lesson.id));

  return (
    <div className="flex flex-col gap-5">
      {fromCache ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-outline-variant bg-surface-container-low px-5 py-3 font-headline font-semibold text-sm">
          <CloudOff className="w-5 h-5 text-warning" aria-hidden="true" /> Offline — showing your saved lesson plan.
        </p>
      ) : null}

      {plans.length === 0 && teacherLessons.length === 0 ? (
        <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center">
          <p className="font-headline font-semibold text-lg">No lesson plan yet</p>
          <p className="font-body text-on-surface-variant">Your teacher will give you one soon.</p>
        </div>
      ) : null}

      {plans.map((a) => {
        const activities = a.plan.activities ?? [];
        const solvedCount = activities.filter(isSolved).length;
        const formattedDue = dueText(a.dueDate);

        return (
          <article key={a.assignmentId} className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4 shadow-sm">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-headline font-extrabold text-2xl text-on-surface">{a.plan.title}</h3>
                {a.plan.description ? <p className="font-body text-base text-on-surface-variant">{a.plan.description}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container text-on-success-container px-4 py-2 font-headline font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Solved {solvedCount} / {activities.length}
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-tertiary-container text-on-tertiary-container px-4 py-2 font-headline font-bold text-sm">
                  <CalendarDays className="w-4 h-4" aria-hidden="true" /> {formattedDue ? `Due ${formattedDue}` : 'No due date'}
                </span>
              </div>
            </header>

            {a.plan.goals ? (
              <p className="rounded-2xl bg-primary-container text-on-primary-container px-5 py-3 font-body text-base">
                <strong className="font-headline">Goal: </strong>{a.plan.goals}
              </p>
            ) : null}

            <ol className="flex flex-col gap-3">
              {activities.map((act, i) => (
                <LessonItem
                  key={act.id}
                  number={i + 1}
                  title={act.title}
                  detail={act.targetWords.length > 0 ? `Words: ${act.targetWords.join(', ')}` : ''}
                  solved={isSolved(act)}
                />
              ))}
            </ol>
          </article>
        );
      })}

      {teacherLessons.length > 0 ? (
        <section
          aria-labelledby="teacher-lessons"
          className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-6 flex flex-col gap-4 shadow-sm"
        >
          <header className="flex flex-wrap items-start justify-between gap-3">
            <h3 id="teacher-lessons" className="font-headline font-extrabold text-2xl text-on-surface">
              Lessons from my teacher
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container text-on-success-container px-4 py-2 font-headline font-bold text-sm">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Solved{' '}
              {teacherLessons.filter(isSolved).length} / {teacherLessons.length}
            </span>
          </header>
          <ol className="flex flex-col gap-3">
            {teacherLessons.map((lesson, i) => (
              <LessonItem
                key={lesson.id}
                number={i + 1}
                title={lesson.title}
                detail={`${lesson.targetCount} ${lesson.targetCount === 1 ? 'word' : 'words'}`}
                solved={isSolved(lesson)}
              />
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
