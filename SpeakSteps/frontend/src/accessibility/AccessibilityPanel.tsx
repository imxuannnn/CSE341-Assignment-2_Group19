import { useEffect, useState } from 'react';
import { Check, Contrast, Gauge, Headphones, MessageSquareText, Sparkles, Type, Volume2 } from 'lucide-react';
import { useAccessibility } from './AccessibilityProvider.tsx';
import { saveStudentSettings, staffAccessibilityApi } from './accessibilityApi.ts';
import {
  AUDIO_MODE_OPTIONS,
  AUDIO_SPEED_OPTIONS,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  TEXT_SIZE_OPTIONS,
  TEXT_SIZE_TO_SCALE,
  type AccessibilitySettings,
  type TextSize,
} from './types.ts';
import type { AudioSpeedPref } from '../types.ts';

// ---------- Presentational controls (tablet-friendly: 64px touch targets) ----------

interface ControlsProps {
  value: AccessibilitySettings;
  onChange: (patch: Partial<AccessibilitySettings>) => void;
  disabled?: boolean;
}

const sampleSize: Record<TextSize, string> = { normal: 'text-xl', large: 'text-2xl', 'extra-large': 'text-4xl' };

function Toggle({
  label,
  help,
  icon: Icon,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  help: string;
  icon: typeof Contrast;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="a11y-target w-full flex items-center gap-4 rounded-3xl border-2 border-outline-variant bg-surface-container-lowest px-5 py-4 text-left cursor-pointer disabled:opacity-60 focus-visible:outline-4 focus-visible:outline-primary"
    >
      <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary-container text-on-primary-container shrink-0">
        <Icon className="w-6 h-6" aria-hidden="true" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-headline font-bold text-lg text-on-surface">{label}</span>
        <span className="block font-body text-sm text-on-surface-variant">{help}</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative inline-flex w-16 h-9 rounded-full shrink-0 border-2 border-outline ${
          checked ? 'bg-primary' : 'bg-surface-container-high'
        }`}
      >
        <span
          className={`absolute top-0.5 w-7 h-7 rounded-full bg-surface-container-lowest border border-outline ${
            checked ? 'left-8' : 'left-0.5'
          }`}
        />
      </span>
      <span className="font-headline font-bold text-sm w-8 text-on-surface">{checked ? 'On' : 'Off'}</span>
    </button>
  );
}

export function SettingsControls({ value, onChange, disabled }: ControlsProps) {
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-3" disabled={disabled}>
        <legend className="flex items-center gap-2 font-headline font-bold text-lg text-on-surface mb-1">
          <Type className="w-5 h-5" aria-hidden="true" /> Text size
        </legend>
        <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Text size">
          {TEXT_SIZE_OPTIONS.map((opt) => {
            const selected = value.textSize === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() =>
                  onChange({ textSize: opt.value, fontScale: TEXT_SIZE_TO_SCALE[opt.value] })
                }
                className={`a11y-target flex flex-col items-center justify-center gap-1 rounded-3xl border-2 px-2 py-3 cursor-pointer focus-visible:outline-4 focus-visible:outline-primary ${
                  selected
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-lowest text-on-surface border-outline-variant'
                }`}
              >
                <span className={`font-headline font-extrabold leading-none ${sampleSize[opt.value]}`}>{opt.sample}</span>
                <span className="font-headline font-bold text-sm flex items-center gap-1">
                  {selected ? <Check className="w-4 h-4" aria-hidden="true" /> : null}
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
        <div className="rounded-3xl border-2 border-outline-variant bg-surface-container-lowest px-5 py-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="a11y-font-scale" className="font-headline font-bold text-base text-on-surface">
              Fine-tune font scale
            </label>
            <span className="font-mono font-bold text-sm text-primary tabular-nums">
              {Math.round(value.fontScale * 100)}%
            </span>
          </div>
          <input
            id="a11y-font-scale"
            type="range"
            min={FONT_SCALE_MIN}
            max={FONT_SCALE_MAX}
            step={0.05}
            disabled={disabled}
            value={value.fontScale}
            onChange={(e) => {
              const scale = Number(e.target.value);
              const textSize: TextSize =
                scale <= 1.05 ? 'normal' : scale >= 1.25 ? 'extra-large' : 'large';
              onChange({ fontScale: scale, textSize });
            }}
            className="w-full accent-primary cursor-pointer"
          />
          <div className="flex justify-between text-xs font-body text-on-surface-variant">
            <span>85%</span>
            <span>100%</span>
            <span>125%</span>
            <span>150%</span>
          </div>
        </div>
      </fieldset>

      <Toggle
        label="High contrast"
        help="Stronger colours and borders"
        icon={Contrast}
        checked={value.highContrast}
        onChange={(v) => onChange({ highContrast: v })}
        disabled={disabled}
      />
      <Toggle
        label="Reduce animation"
        help="Calmer screen with less movement"
        icon={Sparkles}
        checked={value.reducedAnimation}
        onChange={(v) => onChange({ reducedAnimation: v })}
        disabled={disabled}
      />
      <Toggle
        label="Sounds"
        help="Play a gentle tone when you tap"
        icon={Volume2}
        checked={value.soundEnabled}
        onChange={(v) => onChange({ soundEnabled: v })}
        disabled={disabled}
      />
      <Toggle
        label="Text-to-speech"
        help="Read target words aloud automatically with speech synthesis"
        icon={MessageSquareText}
        checked={value.textToSpeechEnabled}
        onChange={(v) => onChange({ textToSpeechEnabled: v })}
        disabled={disabled}
      />

      <fieldset className="flex flex-col gap-3" disabled={disabled}>
        <legend className="flex items-center gap-2 font-headline font-bold text-lg text-on-surface mb-1">
          <Headphones className="w-5 h-5" aria-hidden="true" /> Preferred audio mode &amp; speed
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Preferred audio mode">
          {AUDIO_MODE_OPTIONS.map((opt) => {
            const selected = value.preferredAudioMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange({ preferredAudioMode: opt.value })}
                className={`a11y-target flex flex-col items-start justify-center gap-1 rounded-3xl border-2 px-4 py-3 text-left cursor-pointer focus-visible:outline-4 focus-visible:outline-primary ${
                  selected
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-lowest text-on-surface border-outline-variant'
                }`}
              >
                <span className="font-headline font-bold text-sm flex items-center gap-1">
                  {selected ? <Check className="w-4 h-4 shrink-0" aria-hidden="true" /> : null}
                  {opt.label}
                </span>
                <span className={`font-body text-xs ${selected ? 'text-on-primary/90' : 'text-on-surface-variant'}`}>
                  {opt.help}
                </span>
              </button>
            );
          })}
        </div>
        <label className="flex flex-col gap-1.5 rounded-3xl border-2 border-outline-variant bg-surface-container-lowest px-5 py-4">
          <span className="font-headline font-bold text-base text-on-surface">
            Voice playback speed
          </span>
          <select
            value={value.audioSpeed}
            disabled={disabled}
            onChange={(e) => onChange({ audioSpeed: e.target.value as AudioSpeedPref })}
            className="min-h-[44px] px-4 rounded-xl border border-outline-variant bg-surface-container-low font-body text-sm text-on-surface"
          >
            {AUDIO_SPEED_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
    </div>
  );
}

function ApplyTimeBadge({ ms }: { ms: number | null }) {
  if (ms === null) return null;
  return (
    <p
      className="inline-flex items-center gap-2 self-start rounded-full bg-success-container text-on-success-container px-4 py-2 font-headline font-bold text-sm"
      data-testid="apply-time"
    >
      <Gauge className="w-4 h-4" aria-hidden="true" />
      Applied in {ms.toFixed(1)} ms {ms < 100 ? '(under 100 ms)' : ''}
    </p>
  );
}

// ---------- Panels ----------

type Status = { kind: 'idle' | 'saved' | 'offline' | 'error'; message: string };
const IDLE: Status = { kind: 'idle', message: '' };

function StatusLine({ status }: { status: Status }) {
  return (
    <p role="status" aria-live="polite" className={`min-h-6 font-body text-sm ${status.kind === 'error' ? 'text-error' : 'text-on-surface-variant'}`}>
      {status.message}
    </p>
  );
}

/** A student's own settings: applied live, saved to the API, cached for offline. */
function StudentPanel({
  token,
  studentId,
  onSettingsChanged,
}: {
  token: string;
  studentId: string;
  onSettingsChanged?: (next: AccessibilitySettings) => void;
}) {
  const { settings, updateAndGet, lastApplyMs } = useAccessibility();
  const [status, setStatus] = useState<Status>(IDLE);

  const onChange = (patch: Partial<AccessibilitySettings>) => {
    const next = updateAndGet(patch); // instant, before any network
    onSettingsChanged?.(next);
    saveStudentSettings(studentId, token, next)
      .then((r) =>
        setStatus(
          r === 'saved'
            ? { kind: 'saved', message: 'Saved.' }
            : { kind: 'offline', message: 'Saved on this device. It will sync when you are back online.' },
        ),
      )
      .catch((e: Error) => setStatus({ kind: 'error', message: e.message }));
  };

  return (
    <div className="flex flex-col gap-4">
      <SettingsControls value={settings} onChange={onChange} />
      <ApplyTimeBadge ms={lastApplyMs} />
      <StatusLine status={status} />
    </div>
  );
}

/** Teacher/admin: tune a student's settings, plus the display of this device. */
function StaffPanel({
  token,
  students,
  onStudentUpdated,
}: {
  token: string;
  students: { id: string; name: string }[];
  onStudentUpdated?: () => void;
}) {
  const { settings, update, lastApplyMs } = useAccessibility();
  const [studentId, setStudentId] = useState(students[0]?.id ?? '');
  const [studentSettings, setStudentSettings] = useState<AccessibilitySettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<Status>(IDLE);

  useEffect(() => {
    if (students.length === 0) {
      setStudentId('');
    } else if (!students.some((s) => s.id === studentId)) {
      setStudentId(students[0].id);
    }
  }, [students, studentId]);

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    setStudentSettings(null);
    setLoading(true);
    setStatus(IDLE);
    staffAccessibilityApi
      .get(studentId, token)
      .then((s) => {
        if (!active) return;
        setStudentSettings(s);
      })
      .catch((e: Error) => {
        if (!active) return;
        setStatus({ kind: 'error', message: e.message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, token]);

  const onStudentChange = (patch: Partial<AccessibilitySettings>) => {
    if (!studentSettings) return;
    setStudentSettings({ ...studentSettings, ...patch }); // optimistic
    staffAccessibilityApi
      .update(studentId, token, patch)
      .then((s) => {
        setStudentSettings(s);
        setStatus({ kind: 'saved', message: 'Saved for this student.' });
        onStudentUpdated?.();
      })
      .catch((e: Error) => setStatus({ kind: 'error', message: e.message }));
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
      <section className="flex flex-col gap-4 bg-surface-container-low border border-outline-variant rounded-3xl p-6" aria-labelledby="a11y-student">
        <h2 id="a11y-student" className="font-headline font-bold text-xl text-on-surface">Student settings</h2>
        {students.length === 0 ? (
          <p className="font-body text-on-surface-variant">No students available yet.</p>
        ) : (
          <>
            <label className="flex flex-col gap-2 font-headline font-bold text-sm text-on-surface">
              Student
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="a11y-target rounded-2xl border-2 border-outline-variant bg-surface-container-lowest px-4 font-body text-base"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            {studentSettings ? (
              <SettingsControls value={studentSettings} onChange={onStudentChange} />
            ) : loading ? (
              <p className="font-body text-on-surface-variant">Loading…</p>
            ) : null}
            <StatusLine status={status} />
          </>
        )}
      </section>

      <section className="flex flex-col gap-4 bg-surface-container-low border border-outline-variant rounded-3xl p-6" aria-labelledby="a11y-device">
        <h2 id="a11y-device" className="font-headline font-bold text-xl text-on-surface">This device</h2>
        <p className="font-body text-sm text-on-surface-variant">How SpeakSteps looks on this screen. Not shared with students.</p>
        <SettingsControls value={settings} onChange={(p) => update(p)} />
        <ApplyTimeBadge ms={lastApplyMs} />
      </section>
    </div>
  );
}

export type AccessibilityPanelProps =
  | {
      role: 'Student';
      token: string;
      studentId: string;
      onSettingsChanged?: (next: AccessibilitySettings) => void;
    }
  | {
      role: 'Teacher' | 'Administrator';
      token: string;
      students: { id: string; name: string }[];
      onStudentUpdated?: () => void;
    };

export function AccessibilityPanel(props: AccessibilityPanelProps) {
  return props.role === 'Student' ? (
    <StudentPanel
      token={props.token}
      studentId={props.studentId}
      onSettingsChanged={props.onSettingsChanged}
    />
  ) : (
    <StaffPanel
      token={props.token}
      students={props.students}
      onStudentUpdated={props.onStudentUpdated}
    />
  );
}
