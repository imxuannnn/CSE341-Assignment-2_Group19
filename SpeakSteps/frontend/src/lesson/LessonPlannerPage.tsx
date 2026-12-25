import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Pencil, Plus, Trash2, Users } from 'lucide-react';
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

type View = { kind: 'list' } | { kind: 'edit'; planId: string | null };

const btn =
  'a11y-target inline-flex items-center justify-center gap-2 rounded-full px-6 font-headline font-bold text-sm cursor-pointer disabled:opacity-60 focus-visible:outline-4 focus-visible:outline-primary';
const field =
  'a11y-target w-full rounded-2xl border-2 border-outline-variant bg-surface-container-lowest px-4 py-2 font-body text-base';

export function LessonPlannerPage({ token, students, classes }: Props) {
  const [view, setView] = useState<View>({ kind: 'list' });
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

  if (view.kind === 'edit') {
    return (
      <PlanEditor
        key={view.planId ?? 'new'}
        token={token}
        planId={view.planId}
        students={students}
        classes={classes}
        onBack={() => {
          setView({ kind: 'list' });
          void reload();
        }}
        onCreated={(id) => setView({ kind: 'edit', planId: id })}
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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <button type="button" className={`${btn} bg-primary text-on-primary`} onClick={() => setView({ kind: 'edit', planId: null })}>
          <Plus className="w-5 h-5" aria-hidden="true" /> New lesson plan
        </button>
      </div>
      {error ? <p role="alert" className="text-error font-body">{error}</p> : null}
      {loading ? <p className="font-body text-on-surface-variant">Loading…</p> : null}
      {!loading && plans.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center">
          <p className="font-headline font-semibold text-lg">No lesson plans yet</p>
          <p className="font-body text-on-surface-variant">Create one, pick activities, then assign it to a student or class.</p>
        </div>
      ) : null}
      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {plans.map((p) => (
          <li key={p.id} className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 flex flex-col gap-3">
            <div>
              <h3 className="font-headline font-bold text-xl">{p.title}</h3>
              {p.description ? <p className="font-body text-sm text-on-surface-variant">{p.description}</p> : null}
            </div>
            <p className="font-body text-sm text-on-surface-variant">
              {p.activityIds.length} activit{p.activityIds.length === 1 ? 'y' : 'ies'} · assigned {p.assignmentCount ?? 0}×
            </p>
            <div className="flex gap-3">
              <button type="button" className={`${btn} bg-primary-container text-on-primary-container`} onClick={() => setView({ kind: 'edit', planId: p.id })}>
                <Pencil className="w-4 h-4" aria-hidden="true" /> Edit &amp; assign
              </button>
              <button type="button" className={`${btn} bg-error-container text-on-error-container`} onClick={() => remove(p)} aria-label={`Delete ${p.title}`}>
                <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------- Editor + assignments ----------------

function PlanEditor({
  token,
  planId,
  students,
  classes,
  onBack,
  onCreated,
}: Props & { planId: string | null; onBack: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [goals, setGoals] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<ActivitySummary[]>([]);
  const [assignments, setAssignments] = useState<PlanAssignment[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // assignment form
  const [targetType, setTargetType] = useState<'student' | 'class'>('class');
  const [targetId, setTargetId] = useState('');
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
    setTargetId('');
  }, [targetType]);

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setMessage(null);
    const input = { title, description, goals, activityIds: selected };
    try {
      if (planId) {
        await lessonApi.update(token, planId, input);
        setMessage('Plan saved.');
      } else {
        const created = await lessonApi.create(token, input);
        onCreated(created.id);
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
                <option value="class">A class</option>
                <option value="student">A student</option>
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
      ) : (
        <p className="font-body text-sm text-on-surface-variant">Save the plan first, then you can assign it to a student or class.</p>
      )}
    </div>
  );
}
