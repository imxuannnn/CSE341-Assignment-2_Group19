import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  FileAudio,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  ACTIVITY_TYPE_LABELS,
  adminPronunciationApi,
  DIFFICULTY_LABELS,
  IMAGE_ACCEPT,
  isYouTubeLink,
  MAX_MEDIA_BYTES,
  MEDIA_LABELS,
  PronunciationApiError,
  publishBlockers,
  teacherPronunciationApi as api,
  VIDEO_ACCEPT,
  type ActivityFormValues,
  type MediaKind,
  type TargetFormValues,
} from '../lib/pronunciationApi.ts';
import type {
  Classroom,
  DifficultyLevel,
  LessonActivity,
  LessonActivityType,
  PronunciationTarget,
  StaffUser,
} from '../types.ts';

interface PronunciationContentPageProps {
  token: string;
  /** The teacher's own classes (workspace.classes). */
  classes: Classroom[];
}

const inputClass =
  'min-h-[44px] px-4 rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface focus-visible:outline-2 focus-visible:outline-primary';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const secondaryBtn =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant text-on-surface hover:bg-primary-container font-headline font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const dangerBtn =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full text-error hover:bg-error-container font-headline font-bold text-sm cursor-pointer disabled:opacity-50';
const iconBtn =
  'inline-flex items-center justify-center w-11 h-11 rounded-full border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');
const fieldsOf = (err: unknown) => (err instanceof PronunciationApiError ? err.fields : {});

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="p-3 rounded-xl bg-error-container text-on-error-container text-sm">
      {message}
    </div>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-on-surface">{label}</span>
      {children}
      {hint && !error ? <span className="text-xs text-on-surface-variant">{hint}</span> : null}
      {error ? <span className="text-xs font-semibold text-error">{error}</span> : null}
    </label>
  );
}

function StatusPill({ published }: { published: boolean }) {
  return published ? (
    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-success-container text-on-success-container text-xs font-bold">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Published
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant text-xs font-bold">
      Draft
    </span>
  );
}

export function PronunciationContentPage({ token, classes }: PronunciationContentPageProps) {
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);

  if (editing) {
    return (
      <ActivityEditor
        token={token}
        classes={classes}
        activityId={editing.id}
        onCreated={(id) => setEditing({ id })}
        onBack={() => setEditing(null)}
      />
    );
  }
  return (
    <ActivityList
      token={token}
      classes={classes}
      onCreate={() => setEditing({ id: null })}
      onEdit={(id) => setEditing({ id })}
    />
  );
}

// ---------- List ----------

function ActivityList({
  token,
  classes,
  onCreate,
  onEdit,
}: {
  token: string;
  classes: Classroom[];
  onCreate: () => void;
  onEdit: (id: string) => void;
}) {
  const [activities, setActivities] = useState<LessonActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const classNames = new Map(classes.map((c) => [c.id, c.name]));

  const load = useCallback(async () => {
    try {
      setActivities(await api.list(token));
      setError(null);
    } catch (err) {
      setError(messageOf(err));
      setActivities((prev) => prev ?? []);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (activity: LessonActivity) => {
    if (!window.confirm(`Delete "${activity.title}" and all of its target words? This cannot be undone.`)) {
      return;
    }
    setBusyId(activity.id);
    try {
      await api.remove(token, activity.id);
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="font-body text-sm text-on-surface-variant max-w-2xl">
          Build pronunciation lessons with target words, optional reference videos, and
          mouth &amp; tongue guidance, then publish them for Administrator approval. Editing an
          approved lesson resets its approval status for re-review.
        </p>
        <button type="button" onClick={onCreate} className={primaryBtn}>
          <Plus className="w-5 h-5" aria-hidden="true" /> New activity
        </button>
      </div>

      <ErrorBanner message={error} />

      {activities === null ? (
        <p className="text-on-surface-variant inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading activities…
        </p>
      ) : activities.length === 0 ? (
        <div className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-12 text-center flex flex-col items-center gap-3 shadow-sm">
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-surface-container-low text-on-surface-variant">
            <FileAudio className="w-7 h-7" aria-hidden="true" />
          </span>
          <p className="font-headline font-semibold text-lg text-on-surface">
            No pronunciation activities yet
          </p>
          <button type="button" onClick={onCreate} className={secondaryBtn}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Create your first activity
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {activities.map((a) => (
            <article
              key={a.id}
              className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-headline font-bold text-lg text-on-surface truncate">{a.title}</h2>
                  <p className="text-xs text-on-surface-variant">
                    {ACTIVITY_TYPE_LABELS[a.activityType]} · {DIFFICULTY_LABELS[a.difficultyLevel]} ·{' '}
                    <span className="tabular-nums">
                      {a.targetCount} {a.targetCount === 1 ? 'target' : 'targets'}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <StatusPill published={a.isPublished} />
                  {a.approvedAt ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-primary-container text-on-primary-container text-xs font-bold">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Approved
                    </span>
                  ) : null}
                </div>
              </div>
              {a.description ? (
                <p className="text-sm text-on-surface-variant line-clamp-2">{a.description}</p>
              ) : null}
              <p className="text-xs text-on-surface-variant">
                For:{' '}
                {a.classIds.length === 0
                  ? 'All my classes'
                  : a.classIds.map((id) => classNames.get(id) ?? id).join(', ')}
              </p>
              <div className="pt-2 border-t border-outline-variant flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void remove(a)}
                  disabled={busyId === a.id}
                  className={dangerBtn}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
                </button>
                <button type="button" onClick={() => onEdit(a.id)} className={secondaryBtn}>
                  <Pencil className="w-4 h-4" aria-hidden="true" /> Edit
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Editor ----------

const emptyActivity: ActivityFormValues = {
  title: '',
  description: '',
  activityType: 'WORD',
  difficultyLevel: 'BEGINNER',
  classIds: [],
};

function ActivityEditor({
  token,
  classes,
  activityId,
  onCreated,
  onBack,
}: {
  token: string;
  classes: Classroom[];
  activityId: string | null;
  onCreated: (id: string) => void;
  onBack: () => void;
}) {
  const [activity, setActivity] = useState<LessonActivity | null>(null);
  const [form, setForm] = useState<ActivityFormValues>(emptyActivity);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [loading, setLoading] = useState(Boolean(activityId));

  const applyActivity = useCallback((a: LessonActivity) => {
    setActivity(a);
    setForm({
      title: a.title,
      description: a.description,
      activityType: a.activityType,
      difficultyLevel: a.difficultyLevel,
      classIds: a.classIds,
    });
  }, []);

  const reload = useCallback(async () => {
    if (!activityId) return;
    try {
      applyActivity(await api.get(token, activityId));
      setError(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [activityId, applyActivity, token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const saveDetails = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setError(null);
    setNotice(null);
    try {
      if (activity) {
        applyActivity(await api.update(token, activity.id, form));
        setNotice('Activity details saved.');
      } else {
        const created = await api.create(token, form);
        applyActivity(created);
        onCreated(created.id);
        setNotice('Activity created. Now add target words below.');
      }
    } catch (err) {
      setFieldErrors(fieldsOf(err));
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async () => {
    if (!activity) return;
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      applyActivity(await api.setPublished(token, activity.id, !activity.isPublished));
      setNotice(activity.isPublished ? 'Activity unpublished. Students can no longer see it.' : 'Activity published to students.');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPublishing(false);
    }
  };

  const toggleClass = (id: string) =>
    setForm((f) => ({
      ...f,
      classIds: f.classIds.includes(id) ? f.classIds.filter((c) => c !== id) : [...f.classIds, id],
    }));

  const targets = activity?.targets ?? [];

  const moveTarget = async (index: number, delta: -1 | 1) => {
    if (!activity) return;
    const ids = targets.map((t) => t.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved!);
    try {
      applyActivity(await api.reorderTargets(token, activity.id, ids));
    } catch (err) {
      setError(messageOf(err));
    }
  };

  if (loading) {
    return (
      <p className="text-on-surface-variant inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading activity…
      </p>
    );
  }

  const blockers = activity ? publishBlockers(activity) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={secondaryBtn}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> All activities
        </button>
        {activity ? <StatusPill published={activity.isPublished} /> : null}
      </div>

      <ErrorBanner message={error} />
      {notice ? (
        <div role="status" className="p-3 rounded-xl bg-success-container text-on-success-container text-sm">
          {notice}
        </div>
      ) : null}

      {/* Details */}
      <form
        onSubmit={saveDetails}
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4"
      >
        <h2 className="font-headline font-bold text-lg text-on-surface">
          {activity ? 'Activity details' : 'New activity'}
        </h2>
        <Field label="Title" error={fieldErrors.title}>
          <input
            className={inputClass}
            value={form.title}
            maxLength={120}
            required
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. The S sound"
          />
        </Field>
        <Field label="Description (optional)" error={fieldErrors.description}>
          <textarea
            className={`${inputClass} py-2 min-h-[80px]`}
            value={form.description}
            maxLength={1000}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="What will students practise?"
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Activity type" error={fieldErrors.activityType}>
            <select
              className={inputClass}
              value={form.activityType}
              onChange={(e) => setForm({ ...form, activityType: e.target.value as LessonActivityType })}
            >
              {Object.entries(ACTIVITY_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Difficulty" error={fieldErrors.difficultyLevel}>
            <select
              className={inputClass}
              value={form.difficultyLevel}
              onChange={(e) => setForm({ ...form, difficultyLevel: e.target.value as DifficultyLevel })}
            >
              {Object.entries(DIFFICULTY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-on-surface mb-1">Assign to classes</legend>
          {classes.length === 0 ? (
            <p className="text-xs text-on-surface-variant">You have no classes yet, so no students will see this activity until you have one.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => (
                <label
                  key={c.id}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-outline-variant bg-surface-container-low cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.classIds.includes(c.id)}
                    onChange={() => toggleClass(c.id)}
                  />
                  <span className="text-sm font-semibold">{c.name}</span>
                </label>
              ))}
            </div>
          )}
          <span className="text-xs text-on-surface-variant">
            Leave every class unticked to share this activity with all of your classes.
          </span>
          {fieldErrors.classIds ? (
            <span className="text-xs font-semibold text-error">{fieldErrors.classIds}</span>
          ) : null}
        </fieldset>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
            {activity ? 'Save details' : 'Create activity'}
          </button>
        </div>
      </form>

      {activity ? (
        <>
          {/* Publish */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline font-bold text-lg text-on-surface">
                {activity.isPublished ? 'Visible to students' : 'Not visible to students yet'}
              </h2>
              {!activity.isPublished && blockers.length > 0 ? (
                <ul className="text-sm text-on-surface-variant list-disc pl-5">
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-on-surface-variant">
                  {activity.isPublished
                    ? 'Changes you make are shown to students straight away.'
                    : 'Ready to publish.'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void togglePublish()}
              disabled={publishing || (!activity.isPublished && blockers.length > 0)}
              className={activity.isPublished ? secondaryBtn : primaryBtn}
            >
              {publishing ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : activity.isPublished ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
              {activity.isPublished ? 'Unpublish' : 'Publish'}
            </button>
          </section>

          {/* Targets */}
          <section className="flex flex-col gap-4">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Target words <span className="tabular-nums text-on-surface-variant">({targets.length})</span>
            </h2>
            {targets.map((t, i) => (
              <TargetCard
                key={t.id}
                token={token}
                target={t}
                index={i}
                total={targets.length}
                onMove={(delta) => void moveTarget(i, delta)}
                onChanged={() => void reload()}
              />
            ))}
            <NewTargetForm token={token} activityId={activity.id} onAdded={() => void reload()} />
          </section>
        </>
      ) : null}
    </div>
  );
}

// ---------- Targets ----------

function targetToForm(t: PronunciationTarget): TargetFormValues {
  return {
    targetText: t.targetText,
    phonemes: t.phonemes.join(' '),
    articulationGuidance: t.articulationGuidance,
    referenceVideoLink: t.referenceVideoLink ?? '',
  };
}

function TargetFields({
  values,
  onChange,
  errors,
}: {
  values: TargetFormValues;
  onChange: (v: TargetFormValues) => void;
  errors: Record<string, string>;
}) {
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Word or phrase" error={errors.targetText}>
          <input
            className={inputClass}
            value={values.targetText}
            maxLength={80}
            required
            onChange={(e) => onChange({ ...values, targetText: e.target.value })}
            placeholder="e.g. sun"
          />
        </Field>
        <Field label="Phonemes" error={errors.phonemes} hint="Separate sounds with spaces, e.g. s ʌ n">
          <input
            className={inputClass}
            value={values.phonemes}
            onChange={(e) => onChange({ ...values, phonemes: e.target.value })}
            placeholder="s ʌ n"
          />
        </Field>
      </div>
      <Field label="Mouth & tongue guidance" error={errors.articulationGuidance}>
        <textarea
          className={`${inputClass} py-2 min-h-[80px]`}
          value={values.articulationGuidance}
          maxLength={1000}
          required
          onChange={(e) => onChange({ ...values, articulationGuidance: e.target.value })}
          placeholder="e.g. Put your teeth close together. Your tongue stays behind your top teeth. Blow air out like a snake."
        />
      </Field>
      <Field
        label="Video link (optional)"
        error={errors.referenceVideoLink}
        hint="Backup for when you can't upload a video. YouTube, Google Drive (shared with anyone who has the link) or a direct .mp4/.webm link. Needs the internet, so it won't work offline."
      >
        <input
          className={inputClass}
          inputMode="url"
          value={values.referenceVideoLink}
          maxLength={500}
          onChange={(e) => onChange({ ...values, referenceVideoLink: e.target.value })}
          placeholder="https://www.youtube.com/watch?v=..."
        />
      </Field>
    </>
  );
}

const NEW_TARGET_FILES: { kind: MediaKind; label: string; accept: string; hint: string }[] = [
  { kind: 'image', label: 'Mouth picture (optional)', accept: IMAGE_ACCEPT, hint: 'PNG, JPG, WEBP or GIF, up to 5 MB.' },
  { kind: 'video', label: 'Reference video (optional)', accept: VIDEO_ACCEPT, hint: 'MP4 or WEBM, up to 20 MB. 5–15 seconds works best.' },
];

const fileTooBig = (kind: MediaKind, file: File): string | null =>
  file.size > MAX_MEDIA_BYTES[kind]
    ? `${MEDIA_LABELS[kind]} files must be ${MAX_MEDIA_BYTES[kind] / (1024 * 1024)} MB or smaller.`
    : null;

/** One not-yet-uploaded file in the "Add a target word" form. */
function FilePicker({
  label,
  accept,
  hint,
  file,
  disabled,
  onPick,
}: {
  label: string;
  accept: string;
  hint: string;
  file: File | undefined;
  disabled: boolean;
  onPick: (file: File | undefined) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="min-w-0 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-3">
      <span className="text-sm font-semibold text-on-surface">{label}</span>
      <p className="text-xs text-on-surface-variant break-words">{file ? file.name : hint}</p>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={label}
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (picked) onPick(picked);
        }}
      />
      <div className="mt-auto flex flex-wrap gap-2">
        <button type="button" className={secondaryBtn} disabled={disabled} onClick={() => input.current?.click()}>
          <Upload className="w-4 h-4" aria-hidden="true" /> {file ? 'Change file' : 'Choose file'}
        </button>
        {file ? (
          <button type="button" className={dangerBtn} disabled={disabled} onClick={() => onPick(undefined)}>
            <X className="w-4 h-4" aria-hidden="true" /> Remove
          </button>
        ) : null}
      </div>
    </div>
  );
}

function NewTargetForm({
  token,
  activityId,
  onAdded,
}: {
  token: string;
  activityId: string;
  onAdded: () => void;
}) {
  const empty: TargetFormValues = { targetText: '', phonemes: '', articulationGuidance: '', referenceVideoLink: '' };
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<Partial<Record<MediaKind, File>>>({});
  /** What is happening right now, or null when idle. */
  const [progress, setProgress] = useState<string | null>(null);
  const saving = progress !== null;

  const pick = (kind: MediaKind, file: File | undefined) => {
    const problem = file ? fileTooBig(kind, file) : null;
    setError(problem);
    if (!problem) setFiles((prev) => ({ ...prev, [kind]: file }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setProgress('Adding word…');
    setErrors({});
    setError(null);
    try {
      const target = await api.addTarget(token, activityId, values);
      // The word exists from here on, so a failed upload must not lead to adding it again.
      const failed: string[] = [];
      for (const { kind } of NEW_TARGET_FILES) {
        const file = files[kind];
        if (!file) continue;
        setProgress(`Uploading ${kind === 'image' ? 'picture' : kind}…`);
        try {
          await api.uploadMedia(token, target.id, kind, file);
        } catch (err) {
          failed.push(`${MEDIA_LABELS[kind]}: ${messageOf(err)}`);
        }
      }
      setValues(empty);
      setFiles({});
      if (failed.length > 0) {
        setError(`"${target.targetText}" was added, but not every file uploaded. Try again from its card above. ${failed.join(' ')}`);
      }
      onAdded();
    } catch (err) {
      setErrors(fieldsOf(err));
      setError(messageOf(err));
    } finally {
      setProgress(null);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="bg-surface-container-low border-2 border-dashed border-outline-variant rounded-3xl p-6 flex flex-col gap-4"
    >
      <h3 className="font-headline font-bold text-base text-on-surface">Add a target word</h3>
      <p className="text-sm text-on-surface-variant">
        Students hear each word in the device&rsquo;s built-in voice, so there is no audio to upload.
      </p>
      <ErrorBanner message={error} />
      <TargetFields values={values} onChange={setValues} errors={errors} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {NEW_TARGET_FILES.map(({ kind, label, accept, hint }) => (
          <FilePicker
            key={kind}
            label={label}
            accept={accept}
            hint={hint}
            file={files[kind]}
            disabled={saving}
            onPick={(file) => pick(kind, file)}
          />
        ))}
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving} className={primaryBtn}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
          {progress ?? 'Add word'}
        </button>
      </div>
    </form>
  );
}

function TargetCard({
  token,
  target,
  index,
  total,
  onMove,
  onChanged,
}: {
  token: string;
  target: PronunciationTarget;
  index: number;
  total: number;
  onMove: (delta: -1 | 1) => void;
  onChanged: () => void;
}) {
  const [values, setValues] = useState(() => targetToForm(target));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'save' | 'delete' | MediaKind>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  // Reset only when this target's saved text changes, so reloads caused by other cards
  // (uploads, reorders) don't wipe unsaved typing here.
  const savedValues = JSON.stringify(targetToForm(target));
  useEffect(() => {
    setValues(JSON.parse(savedValues) as TargetFormValues);
  }, [savedValues]);

  const dirty = JSON.stringify(values) !== savedValues;

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    setErrors({});
    try {
      await fn();
      onChanged();
    } catch (err) {
      setErrors(fieldsOf(err));
      setError(messageOf(err));
    } finally {
      setBusy(null);
    }
  };

  const upload = (kind: MediaKind, file: File | undefined) => {
    if (!file) return;
    const problem = fileTooBig(kind, file);
    if (problem) {
      setError(problem);
      return;
    }
    void run(kind, () => api.uploadMedia(token, target.id, kind, file));
  };

  return (
    <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-headline font-bold text-base text-on-surface">
          <span className="tabular-nums text-on-surface-variant">{index + 1}.</span> {target.targetText}
        </h3>
        <div className="flex items-center gap-2">
          <button type="button" className={iconBtn} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${target.targetText} up`}>
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={iconBtn} disabled={index === total - 1} onClick={() => onMove(1)} aria-label={`Move ${target.targetText} down`}>
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />
      <TargetFields values={values} onChange={setValues} errors={errors} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Articulation image */}
        <div className="md:col-span-2 rounded-2xl border border-outline-variant bg-surface-container-low p-4 flex flex-col gap-3">
          <span className="text-sm font-semibold text-on-surface">Mouth picture (optional)</span>
          {target.articulationImageUrl ? (
            <img
              src={target.articulationImageUrl}
              alt={`Mouth position for ${target.targetText}`}
              className="max-h-40 w-auto rounded-xl border border-outline-variant object-contain bg-surface-container-lowest"
            />
          ) : (
            <p className="text-xs text-on-surface-variant">PNG, JPG, WEBP or GIF, up to 5 MB.</p>
          )}
          <input
            ref={imageInput}
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              upload('image', e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => imageInput.current?.click()}>
              {busy === 'image' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="w-4 h-4" aria-hidden="true" />}
              {target.articulationImageUrl ? 'Replace picture' : 'Upload picture'}
            </button>
            {target.articulationImageUrl ? (
              <button type="button" className={dangerBtn} disabled={busy !== null} onClick={() => void run('image', () => api.removeMedia(token, target.id, 'image'))}>
                <X className="w-4 h-4" aria-hidden="true" /> Remove
              </button>
            ) : null}
          </div>
        </div>

        {/* Reference video */}
        <div className="md:col-span-2 rounded-2xl border border-outline-variant bg-surface-container-low p-4 flex flex-col gap-3">
          <span className="text-sm font-semibold text-on-surface">Reference video (optional)</span>
          {target.referenceVideoUrl ? (
            <video
              controls
              playsInline
              preload="metadata"
              src={target.referenceVideoUrl}
              aria-label={`Reference video for ${target.targetText}`}
              className="max-h-64 w-full rounded-xl border border-outline-variant bg-surface-container-lowest"
            >
              Your browser cannot play this video.
            </video>
          ) : (
            <p className="text-xs text-on-surface-variant">
              MP4 or WEBM, up to 20 MB. A 5–15 second clip of the mouth works best, and is saved on students&rsquo; devices for offline use.
            </p>
          )}
          {target.referenceVideoLink ? (
            <p className="text-xs text-on-surface-variant">
              {target.referenceVideoUrl
                ? isYouTubeLink(target.referenceVideoLink)
                  ? 'Students see the uploaded video, plus a Watch on YouTube button.'
                  : 'Students see the uploaded video. The link is used only if it will not play.'
                : 'No upload, so students see the linked video.'}{' '}
              <a href={target.referenceVideoLink} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">
                Check the link
              </a>
            </p>
          ) : null}
          <input
            ref={videoInput}
            type="file"
            accept={VIDEO_ACCEPT}
            className="hidden"
            onChange={(e) => {
              upload('video', e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => videoInput.current?.click()}>
              {busy === 'video' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Video className="w-4 h-4" aria-hidden="true" />}
              {target.referenceVideoUrl ? 'Replace video' : 'Upload video'}
            </button>
            {target.referenceVideoUrl ? (
              <button type="button" className={dangerBtn} disabled={busy !== null} onClick={() => void run('video', () => api.removeMedia(token, target.id, 'video'))}>
                <X className="w-4 h-4" aria-hidden="true" /> Remove
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-outline-variant flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          className={dangerBtn}
          disabled={busy !== null}
          onClick={() => {
            if (window.confirm(`Delete "${target.targetText}"?`)) {
              void run('delete', () => api.removeTarget(token, target.id));
            }
          }}
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete word
        </button>
        <button
          type="button"
          className={primaryBtn}
          disabled={!dirty || busy !== null}
          onClick={() => void run('save', () => api.updateTarget(token, target.id, values))}
        >
          {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
          Save word
        </button>
      </div>
    </article>
  );
}

// ---------- Administrator Content Approval (Administrator.approveContent) ----------

export function AdminContentApprovalPage({
  token,
  staffUsers,
  classes,
}: {
  token: string;
  staffUsers: StaffUser[];
  classes: Classroom[];
}) {
  const [activities, setActivities] = useState<LessonActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved'>('all');

  const authorNames = new Map(staffUsers.map((u) => [u.id, u.displayName || u.name]));
  const classNames = new Map(classes.map((c) => [c.id, c.name]));

  const load = useCallback(async () => {
    try {
      setActivities(await adminPronunciationApi.listAll(token));
      setError(null);
    } catch (err) {
      setError(messageOf(err));
      setActivities((prev) => prev ?? []);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleApproval = async (activity: LessonActivity, approve: boolean) => {
    setBusyId(activity.id);
    setError(null);
    try {
      const updated = approve
        ? await adminPronunciationApi.approve(token, activity.id)
        : await adminPronunciationApi.unapprove(token, activity.id);
      setActivities((cur) => (cur ? cur.map((a) => (a.id === updated.id ? updated : a)) : cur));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyId(null);
    }
  };

  const filtered = (activities ?? []).filter((a) => {
    if (filter === 'pending') return !a.approvedAt;
    if (filter === 'approved') return Boolean(a.approvedAt);
    return true;
  });

  const pendingCount = (activities ?? []).filter((a) => !a.approvedAt).length;
  const approvedCount = (activities ?? []).filter((a) => Boolean(a.approvedAt)).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="font-body text-sm text-on-surface-variant max-w-2xl">
          Review teacher-created pronunciation lessons and approve content for PPDK USM learners.
        </p>
        <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-1">
          {(
            [
              { id: 'all', label: `All (${activities?.length ?? 0})` },
              { id: 'pending', label: `Pending Review (${pendingCount})` },
              { id: 'approved', label: `Approved (${approvedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-1.5 rounded-full font-headline font-bold text-xs cursor-pointer transition-colors ${
                filter === tab.id
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner message={error} />

      {activities === null ? (
        <p className="text-on-surface-variant inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading pronunciation content…
        </p>
      ) : filtered.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-10 text-center">
          <p className="font-headline font-bold text-lg text-on-surface">
            No pronunciation lessons match this filter
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filtered.map((a) => {
            const isApproved = Boolean(a.approvedAt);
            const author = authorNames.get(a.createdBy) ?? 'Teacher';
            const approver = a.approvedBy ? (authorNames.get(a.approvedBy) ?? 'Administrator') : null;
            return (
              <article
                key={a.id}
                className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-headline font-bold text-lg text-on-surface truncate">
                      {a.title}
                    </h2>
                    <p className="text-xs text-on-surface-variant">
                      By <strong className="text-on-surface">{author}</strong> ·{' '}
                      {ACTIVITY_TYPE_LABELS[a.activityType]} · {DIFFICULTY_LABELS[a.difficultyLevel]} ·{' '}
                      <span className="tabular-nums">
                        {a.targetCount} {a.targetCount === 1 ? 'target' : 'targets'}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <StatusPill published={a.isPublished} />
                    {isApproved ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-primary-container text-on-primary-container text-xs font-bold">
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Approved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-warning-container text-on-warning-container text-xs font-bold">
                        Pending
                      </span>
                    )}
                  </div>
                </div>

                {a.description ? (
                  <p className="text-sm text-on-surface-variant">{a.description}</p>
                ) : null}

                {a.targets && a.targets.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {a.targets.slice(0, 8).map((t) => (
                      <span
                        key={t.id}
                        className="px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface"
                      >
                        {t.targetText}
                      </span>
                    ))}
                    {a.targets.length > 8 ? (
                      <span className="px-2.5 py-1 text-xs text-on-surface-variant">
                        +{a.targets.length - 8} more
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <p className="text-xs text-on-surface-variant">
                  Classes:{' '}
                  {a.classIds.length === 0
                    ? 'All classes'
                    : a.classIds.map((id) => classNames.get(id) ?? id).join(', ')}
                  {isApproved && a.approvedAt
                    ? ` · Approved by ${approver} on ${new Date(a.approvedAt).toLocaleDateString()}`
                    : ''}
                </p>

                <div className="pt-2 border-t border-outline-variant flex items-center justify-end gap-2">
                  {isApproved ? (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => void toggleApproval(a, false)}
                      className={secondaryBtn}
                    >
                      Revoke Approval
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => void toggleApproval(a, true)}
                      className={primaryBtn}
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" /> Approve Content
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
