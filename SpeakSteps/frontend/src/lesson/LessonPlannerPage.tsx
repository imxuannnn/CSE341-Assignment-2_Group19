import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronRight, FolderOpen, Pencil, Plus, Trash2, User, Users } from 'lucide-react';
import type { LessonPlanStatus } from '../types.ts';
import {
  lessonApi,
  type ActivitySummary,
  type LessonPlan,
  type PlanAssignment,
} from './lessonApi.ts';

interface Props {
  token: string;
  students: { id: string; name: string; classId: string }[];
  classes: { id: string; name: string }[];
}

type View =
  | { kind: 'list' }
  | { kind: 'student'; studentId: string }
  | { kind: 'edit'; planId: string | null; defaultStudentId?: string; returnStudentId?: string };

const btn =
  'a11y-target inline-flex items-center justify-center gap-2 rounded-full px-6 font-headline font-bold text-sm cursor-pointer disabled:opacity-60 focus-visible:outline-4 focus-visible:outline-primary';
const field =
  'a11y-target w-full rounded-2xl border-2 border-outline-variant bg-surface-container-lowest px-4 py-2 font-body text-base';

function plansForStudent(plans: LessonPlan[], student: { id: string; classId: string }): LessonPlan[] {
  return plans.filter((p) =>
    (p.assignments ?? []).some(
      (a) =>
        (a.targetType === 'student' && a.studentId === student.id) ||
        (a.targetType === 'class' && Boolean(student.classId) && a.classId === student.classId),
    ),
  );
}

export function LessonPlannerPage({ token, students, classes }: Props) {
  const [view, setView] = useState<View>({ kind: 'list' });
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'by-student' | 'all'>('by-student');
  const [plans, setPlans] = useState<LessonPlan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setPlans(await lessonApi.list(token));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load lesson plans.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const unassignedPlans = useMemo(
    () => plans.filter((p) => (p.assignments?.length ?? p.assignmentCount ?? 0) === 0),
    [plans],
  );

  if (view.kind === 'edit') {
    const returnView: View = view.returnStudentId
      ? { kind: 'student', studentId: view.returnStudentId }
      : { kind: 'list' };
    return (
      <PlanEditor
        key={`${view.planId ?? 'new'}-${view.defaultStudentId ?? ''}`}
        token={token}
        planId={view.planId}
        defaultStudentId={view.defaultStudentId}
        students={students}
        classes={classes}
        onBack={() => {
          setEditorNotice(null);
          setView(returnView);
          void reload();
        }}
        initialMessage={editorNotice}
        onCreated={(id, notice) => {
          setEditorNotice(notice ?? null);
          setView({
            kind: 'edit',
            planId: id,
            defaultStudentId: view.defaultStudentId,
            returnStudentId: view.returnStudentId,
          });
        }}
      />
    );
  }

  const remove = async (p: LessonPlan) => {
    if (!window.confirm(`Delete "${p.title}"? Students will no longer see it.`)) return;
    try {
      await lessonApi.remove(token, p.id);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the plan.');
    }
  };

  const renderPlanCard = (p: LessonPlan, returnStudentId?: string) => {
    const targetLabels = (p.assignments ?? []).map((a) => a.targetName);
    const scheduleText =
      p.startDate || p.endDate
        ? [
            p.startDate ? new Date(p.startDate).toLocaleDateString() : 'Open start',
            p.endDate ? new Date(p.endDate).toLocaleDateString() : 'Open end',
          ].join(' – ')
        : null;
    return (
      <li key={p.id} className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-headline font-bold text-xl">{p.title}</h3>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-headline font-bold text-xs ${
                  p.status === 'DRAFT'
                    ? 'bg-warning-container text-on-warning-container'
                    : 'bg-success-container text-on-success-container'
                }`}
              >
                {p.status === 'DRAFT' ? (
                  'Draft'
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Published
                  </>
                )}
              </span>
            </div>
            {p.description ? <p className="font-body text-sm text-on-surface-variant">{p.description}</p> : null}
          </div>
          {targetLabels.length > 0 ? (
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container font-headline font-bold text-xs">
              For: {targetLabels.join(', ')}
            </span>
          ) : (
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant font-headline font-bold text-xs">
              Unassigned
            </span>
          )}
        </div>
        {p.goals ? (
          <p className="font-body text-sm text-on-surface-variant">
            <strong className="font-headline text-on-surface">Goal:</strong> {p.goals}
          </p>
        ) : null}
        <p className="font-body text-sm text-on-surface-variant flex flex-wrap items-center gap-2">
          <span>
            {p.activityIds.length} activit{p.activityIds.length === 1 ? 'y' : 'ies'}
          </span>
          {scheduleText ? (
            <span className="inline-flex items-center gap-1">
              · <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" /> {scheduleText}
            </span>
          ) : null}
          {(p.assignments ?? []).some((a) => a.dueDate)
            ? ` · Due ${new Date(
                (p.assignments ?? []).find((a) => a.dueDate)!.dueDate!,
              ).toLocaleDateString()}`
            : ''}
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={`${btn} bg-primary-container text-on-primary-container`}
            onClick={() => setView({ kind: 'edit', planId: p.id, returnStudentId })}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" /> Edit &amp; assign
          </button>
          <button
            type="button"
            className={`${btn} bg-error-container text-on-error-container`}
            onClick={() => remove(p)}
            aria-label={`Delete ${p.title}`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
          </button>
        </div>
      </li>
    );
  };

  if (view.kind === 'student') {
    const stu = students.find((s) => s.id === view.studentId);
    if (!stu) {
      setView({ kind: 'list' });
      return null;
    }
    const stuPlans = plansForStudent(plans, stu);
    const clsName = stu.classId ? classMap.get(stu.classId) : undefined;

    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setView({ kind: 'list' })}
            className={`${btn} bg-surface-container-low border border-outline-variant text-on-surface`}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to students
          </button>
          <button
            type="button"
            className={`${btn} bg-primary text-on-primary`}
            onClick={() =>
              setView({
                kind: 'edit',
                planId: null,
                defaultStudentId: stu.id,
                returnStudentId: stu.id,
              })
            }
          >
            <Plus className="w-5 h-5" aria-hidden="true" /> New lesson plan for {stu.name}
          </button>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 flex items-center gap-4">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary-container text-primary shrink-0">
            <User className="w-6 h-6" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-headline font-bold text-2xl text-on-surface">
              Lesson Plans for {stu.name}
            </h2>
            <p className="font-body text-sm text-on-surface-variant">
              {clsName ? `${clsName} · ` : ''}
              {stuPlans.length} assigned lesson plan{stuPlans.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {error ? <p role="alert" className="text-error font-body">{error}</p> : null}

        {stuPlans.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center">
            <p className="font-headline font-semibold text-lg">No lesson plans for {stu.name} yet</p>
            <p className="font-body text-on-surface-variant">
              Click &ldquo;New lesson plan for {stu.name}&rdquo; to create and assign one.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {stuPlans.map((p) => renderPlanCard(p, stu.id))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-1">
          <button
            type="button"
            onClick={() => setTab('by-student')}
            className={`px-5 py-2 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
              tab === 'by-student'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            By Student ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`px-5 py-2 rounded-full font-headline font-bold text-sm cursor-pointer transition-colors ${
              tab === 'all'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            All Plans ({plans.length})
          </button>
        </div>

        <button type="button" className={`${btn} bg-primary text-on-primary`} onClick={() => setView({ kind: 'edit', planId: null })}>
          <Plus className="w-5 h-5" aria-hidden="true" /> New lesson plan
        </button>
      </div>

      {error ? <p role="alert" className="text-error font-body">{error}</p> : null}
      {loading ? <p className="font-body text-on-surface-variant">Loading…</p> : null}

      {!loading && tab === 'by-student' ? (
        <>
          {students.length === 0 ? (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center">
              <p className="font-headline font-semibold text-lg">No students assigned yet</p>
              <p className="font-body text-on-surface-variant">Switch to &ldquo;All Plans&rdquo; or assign students to your class.</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {students.map((stu) => {
                const stuPlans = plansForStudent(plans, stu);
                const clsName = stu.classId ? classMap.get(stu.classId) : undefined;
                return (
                  <li key={stu.id}>
                    <button
                      type="button"
                      onClick={() => setView({ kind: 'student', studentId: stu.id })}
                      className="w-full text-left bg-surface-container-lowest border-2 border-outline-variant hover:border-primary rounded-3xl p-6 flex items-center justify-between gap-4 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary-container text-primary shrink-0">
                          <FolderOpen className="w-6 h-6" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-headline font-bold text-lg text-on-surface truncate">
                            {stu.name}
                          </p>
                          <p className="font-body text-sm text-on-surface-variant truncate">
                            {clsName || 'No class'} · {stuPlans.length} plan{stuPlans.length === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-on-surface-variant shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {unassignedPlans.length > 0 ? (
            <section className="flex flex-col gap-3 pt-2">
              <h2 className="font-headline font-bold text-lg text-on-surface">
                Unassigned Lesson Plans ({unassignedPlans.length})
              </h2>
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {unassignedPlans.map((p) => renderPlanCard(p))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      {!loading && tab === 'all' ? (
        plans.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center">
            <p className="font-headline font-semibold text-lg">No lesson plans yet</p>
            <p className="font-body text-on-surface-variant">Create one, pick activities, then assign it to a student or class.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {plans.map((p) => renderPlanCard(p))}
          </ul>
        )
      ) : null}
    </div>
  );
}

// ---------------- Editor + assignments ----------------

function PlanEditor({
  token,
  planId,
  defaultStudentId,
  initialMessage,
  students,
  classes,
  onBack,
  onCreated,
}: Props & {
  planId: string | null;
  defaultStudentId?: string;
  initialMessage?: string | null;
  onBack: () => void;
  onCreated: (id: string, notice?: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [goals, setGoals] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<LessonPlanStatus>('PUBLISHED');
  const [selected, setSelected] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<ActivitySummary[]>([]);
  const [assignments, setAssignments] = useState<PlanAssignment[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(initialMessage ?? null);
  const [saving, setSaving] = useState(false);

  // assignment form
  const [targetType, setTargetType] = useState<'student' | 'class'>('student');
  const [targetId, setTargetId] = useState(defaultStudentId ?? '');
  const [dueDate, setDueDate] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const acts = await lessonApi.activities(token);
        if (active) setCatalog(acts);
        if (planId) {
          const { plan, assignments: a } = await lessonApi.get(token, planId);
          if (!active) return;
          setTitle(plan.title);
          setDescription(plan.description);
          setGoals(plan.goals);
          setStartDate(plan.startDate ? plan.startDate.slice(0, 10) : '');
          setEndDate(plan.endDate ? plan.endDate.slice(0, 10) : '');
          setStatus(plan.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED');
          setSelected(plan.activityIds);
          setAssignments(a);
        }
      } catch (e) {
        if (active) setMessage(e instanceof Error ? e.message : 'Could not load.');
      }
    })();
    return () => {
      active = false;
    };
  }, [token, planId]);

  useEffect(() => {
    setTargetId(targetType === 'student' && defaultStudentId ? defaultStudentId : '');
  }, [defaultStudentId, targetType]);

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setMessage(null);
    const input = {
      title,
      description,
      goals,
      activityIds: selected,
      startDate: startDate || null,
      endDate: endDate || null,
      status,
    };
    try {
      if (planId) {
        await lessonApi.update(token, planId, input);
        setMessage('Plan saved.');
      } else {
        const created = await lessonApi.create(token, input);
        if (targetId) {
          try {
            const a = await lessonApi.assign(token, created.id, {
              ...(targetType === 'student' ? { studentId: targetId } : { classId: targetId }),
              ...(dueDate ? { dueDate } : {}),
            });
            onCreated(created.id, `Plan created and assigned to ${a.targetName}.`);
          } catch (assignErr) {
            onCreated(
              created.id,
              `Plan created, but could not assign: ${assignErr instanceof Error ? assignErr.message : 'Try again below.'}`,
            );
          }
        } else {
          onCreated(created.id, 'Plan created.');
        }
      }
    } catch (err) {
      const fields = (err as { fields?: Record<string, string> }).fields;
      setMessage(err instanceof Error ? err.message : 'Could not save.');
      if (fields) setFieldErrors(fields);
    } finally {
      setSaving(false);
    }
  };

  const assign = async () => {
    if (!planId || !targetId) return;
    setMessage(null);
    try {
      const a = await lessonApi.assign(token, planId, {
        ...(targetType === 'student' ? { studentId: targetId } : { classId: targetId }),
        ...(dueDate ? { dueDate } : {}),
      });
      setAssignments((cur) => [a, ...cur]);
      setTargetId('');
      setDueDate('');
      setMessage(`Assigned to ${a.targetName}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not assign.');
    }
  };

  const unassign = async (a: PlanAssignment) => {
    if (!planId) return;
    try {
      await lessonApi.unassign(token, planId, a.id);
      setAssignments((cur) => cur.filter((x) => x.id !== a.id));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not remove.');
    }
  };

  const options = targetType === 'student' ? students : classes;
  const usingPlaceholders = catalog.some((a) => a.source === 'placeholder');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <button type="button" onClick={onBack} className={`${btn} bg-surface-container-low border border-outline-variant text-on-surface`}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to plans
        </button>
      </div>

      <form onSubmit={save} className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 flex flex-col gap-4">
        <h2 className="font-headline font-bold text-xl">{planId ? 'Edit lesson plan' : 'New lesson plan'}</h2>

        <label className="flex flex-col gap-1 font-headline font-bold text-sm">
          Title
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          {fieldErrors.title ? <span className="text-error font-body text-sm">{fieldErrors.title}</span> : null}
        </label>
        <label className="flex flex-col gap-1 font-headline font-bold text-sm">
          Description
          <textarea className={field} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 font-headline font-bold text-sm">
          Learning goals
          <textarea className={field} rows={2} value={goals} onChange={(e) => setGoals(e.target.value)} />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 font-headline font-bold text-sm">
            Schedule start date (optional)
            <input
              type="date"
              className={field}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            {fieldErrors.startDate ? <span className="text-error font-body text-sm">{fieldErrors.startDate}</span> : null}
          </label>
          <label className="flex flex-col gap-1 font-headline font-bold text-sm">
            Schedule end date (optional)
            <input
              type="date"
              className={field}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            {fieldErrors.endDate ? <span className="text-error font-body text-sm">{fieldErrors.endDate}</span> : null}
          </label>
          <label className="flex flex-col gap-1 font-headline font-bold text-sm">
            Plan status
            <select
              className={field}
              value={status}
              onChange={(e) => setStatus(e.target.value as LessonPlanStatus)}
            >
              <option value="PUBLISHED">Published (visible to assigned students)</option>
              <option value="DRAFT">Draft (hidden from students)</option>
            </select>
          </label>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-headline font-bold text-sm mb-1">Activities ({selected.length} selected)</legend>
          {usingPlaceholders ? (
            <p className="font-body text-sm text-warning">Showing placeholder activities — publish pronunciation content to use real ones.</p>
          ) : null}
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {catalog.map((a) => {
              const on = selected.includes(a.id);
              return (
                <li key={a.id}>
                  <label className={`a11y-target flex items-center gap-3 rounded-2xl border-2 px-4 py-2 cursor-pointer ${on ? 'border-primary bg-primary-container' : 'border-outline-variant bg-surface-container-low'}`}>
                    <input type="checkbox" className="w-6 h-6 accent-primary" checked={on} onChange={() => toggle(a.id)} />
                    <span className="min-w-0">
                      <span className="block font-headline font-bold text-sm truncate">{a.title}</span>
                      <span className="block font-body text-xs text-on-surface-variant truncate">{a.targetWords.join(', ') || a.description}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {fieldErrors.activityIds ? <span className="text-error font-body text-sm">{fieldErrors.activityIds}</span> : null}
        </fieldset>

        {!planId ? (
          <fieldset className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-container-low p-4">
            <legend className="font-headline font-bold text-sm px-1 flex items-center gap-2">
              <Users className="w-4 h-4" aria-hidden="true" /> Assign to (optional)
            </legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <label className="flex flex-col gap-1 font-headline font-bold text-sm">
                Assign to
                <select className={field} value={targetType} onChange={(e) => setTargetType(e.target.value as 'student' | 'class')}>
                  <option value="student">A student</option>
                  <option value="class">A class</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 font-headline font-bold text-sm">
                {targetType === 'student' ? 'Student' : 'Class'}
                <select className={field} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                  <option value="">Leave unassigned</option>
                  {options.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-headline font-bold text-sm">
                Due date (optional)
                <input type="date" className={field} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </label>
            </div>
          </fieldset>
        ) : null}

        <div className="flex items-center gap-4">
          <button type="submit" disabled={saving} className={`${btn} bg-primary text-on-primary`}>{saving ? 'Saving…' : planId ? 'Save changes' : 'Create plan'}</button>
          {message ? <p role="status" className="font-body text-sm text-on-surface-variant">{message}</p> : null}
        </div>
      </form>

      {planId ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 flex flex-col gap-4" aria-labelledby="assign-h">
          <h2 id="assign-h" className="font-headline font-bold text-xl flex items-center gap-2"><Users className="w-5 h-5" aria-hidden="true" /> Assign this plan</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <label className="flex flex-col gap-1 font-headline font-bold text-sm">
              Assign to
              <select className={field} value={targetType} onChange={(e) => setTargetType(e.target.value as 'student' | 'class')}>
                <option value="student">A student</option>
                <option value="class">A class</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-headline font-bold text-sm">
              {targetType === 'student' ? 'Student' : 'Class'}
              <select className={field} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                <option value="">Choose…</option>
                {options.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-headline font-bold text-sm">
              Due date (optional)
              <input type="date" className={field} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
            <button type="button" disabled={!targetId} onClick={assign} className={`${btn} bg-secondary text-on-secondary`}>Assign</button>
          </div>

          {assignments.length === 0 ? (
            <p className="font-body text-sm text-on-surface-variant">Not assigned to anyone yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {assignments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 rounded-2xl border border-outline-variant bg-surface-container-low px-4 py-2">
                  <span className="font-body text-base">
                    <strong className="font-headline">{a.targetName}</strong>
                    <span className="text-on-surface-variant"> · {a.targetType}{a.dueDate ? ` · due ${new Date(a.dueDate).toLocaleDateString()}` : ''}</span>
                  </span>
                  <button type="button" onClick={() => unassign(a)} className={`${btn} bg-error-container text-on-error-container`} aria-label={`Remove assignment for ${a.targetName}`}>
                    <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
