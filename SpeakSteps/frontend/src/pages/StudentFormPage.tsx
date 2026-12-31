import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AVATAR_META, AvatarImage } from '../components/AvatarImage.tsx';
import { apiFetch } from '../lib/api.ts';
import type {
  AudioSpeedPref,
  AvatarKey,
  Classroom,
  LearningLevel,
  PreferredAudioMode,
  StudentProfile,
  TextSizePref,
} from '../types.ts';

interface StudentFormPageProps {
  token: string;
  student: StudentProfile | null;
  classes: Classroom[];
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const AVATAR_KEYS: AvatarKey[] = ['amina', 'daniel', 'mei', 'farhan'];

export function StudentFormPage({
  token,
  student,
  classes,
  onBack,
  onSaved,
}: StudentFormPageProps) {
  const isEditing = Boolean(student);

  const [name, setName] = useState(student?.name || '');
  const [fullName, setFullName] = useState(student?.fullName || '');
  const [age, setAge] = useState(student?.age ? String(student.age) : '');
  const [studentId, setStudentId] = useState(student?.studentId || '');
  const [classId, setClassId] = useState(student?.classId || '');
  const [personalEmail, setPersonalEmail] = useState(student?.personalEmail || '');
  const [pin, setPin] = useState('');
  const [avatar, setAvatar] = useState<AvatarKey>(student?.avatar || 'amina');
  const [textSize, setTextSize] = useState<TextSizePref>(
    student?.preferences.textSize || 'Large (Recommended)',
  );
  const [audioSpeed, setAudioSpeed] = useState<AudioSpeedPref>(
    student?.preferences.audioSpeed || 'Slow & Clear (0.85x)',
  );
  const [soundEnabled, setSoundEnabled] = useState(
    student?.preferences.soundEnabled ?? true,
  );
  const [highContrast, setHighContrast] = useState(
    student?.preferences.highContrast ?? false,
  );
  const [reducedMotion, setReducedMotion] = useState(
    student?.preferences.reducedMotion ?? true,
  );
  const [textToSpeechEnabled, setTextToSpeechEnabled] = useState(
    student?.preferences.textToSpeechEnabled ?? true,
  );
  const [preferredAudioMode, setPreferredAudioMode] = useState<PreferredAudioMode>(
    student?.preferences.preferredAudioMode || 'BOTH',
  );
  const [fontScale, setFontScale] = useState<number>(
    student?.preferences.fontScale ?? 1.125,
  );
  const [learningLevel, setLearningLevel] = useState<LearningLevel>(
    student?.learningLevel || 'BEGINNER',
  );
  const [individualGoals, setIndividualGoals] = useState(
    student?.individualGoals || '',
  );
  const [dailyGoalWords, setDailyGoalWords] = useState(
    student?.dailyGoalWords ? String(student.dailyGoalWords) : '',
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);

    if (!name.trim()) {
      setError('Please provide the Student Full Name.');
      return;
    }

    if (!isEditing && !/^\d{4}$/.test(pin.trim())) {
      setError('Please enter a valid 4-digit numeric PIN for the new student.');
      return;
    }

    if (isEditing && pin.trim() && !/^\d{4}$/.test(pin.trim())) {
      setError('If resetting the PIN, please enter exactly 4 numeric digits.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        fullName: fullName.trim(),
        age: age.trim() ? Number.parseInt(age.trim(), 10) : null,
        ...(isEditing ? { studentId: studentId.trim() } : {}),
        classId,
        personalEmail: personalEmail.trim(),
        avatar,
        learningLevel,
        individualGoals: individualGoals.trim(),
        dailyGoalWords: dailyGoalWords.trim() ? Number.parseInt(dailyGoalWords.trim(), 10) : 0,
        ...(pin.trim() ? { pin: pin.trim() } : {}),
        preferences: {
          textSize,
          audioSpeed,
          soundEnabled,
          highContrast,
          reducedMotion,
          textToSpeechEnabled,
          preferredAudioMode,
          fontScale,
        },
      };

      if (isEditing && student) {
        await apiFetch(
          `/api/staff/students/${student.id}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
          token,
        );
      } else {
        const res = await apiFetch<{ student?: { studentId?: string } }>(
          '/api/staff/students',
          { method: 'POST', body: JSON.stringify(payload) },
          token,
        );
        if (res.student?.studentId) {
          setStudentId(res.student.studentId);
        }
      }

      setSuccess(true);
      setPin('');
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save student profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex items-center gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-sm cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Students</span>
        </button>
        <h1 className="font-headline font-bold text-xl md:text-2xl text-on-surface">
          {isEditing ? `Edit Student Profile · ${student?.name}` : 'Add Student Profile'}
        </h1>
      </header>

      <main className="flex-1 py-8 px-4 max-w-3xl w-full mx-auto flex flex-col gap-6">
        {success ? (
          <div
            role="status"
            className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="font-body text-base">
                Student profile and accessibility preferences saved successfully.
              </span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-1.5 rounded-full bg-surface-container-lowest text-success font-headline font-bold text-xs cursor-pointer"
            >
              Return to List
            </button>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-error-container text-on-error-container flex items-center gap-2"
          >
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="font-body text-base">{error}</span>
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit}
          className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-8"
          noValidate
        >
          {/* Basic Details */}
          <section className="flex flex-col gap-4">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Student Details
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Display Name *
                </span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter student display name"
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Student ID
                </span>
                <input
                  type="text"
                  readOnly
                  value={studentId}
                  placeholder="Auto-generated on save (e.g. STU-110)"
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface-variant font-mono cursor-not-allowed"
                />
                <span className="font-body text-xs text-on-surface-variant">
                  {isEditing
                    ? 'Student ID is assigned automatically and cannot be changed here.'
                    : 'Assigned automatically in sequence when you save.'}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Assigned Class
                </span>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                >
                  <option value="">Select a class</option>
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.classCode})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  {isEditing
                    ? 'Reset 4-Digit Student PIN (optional)'
                    : 'Set 4-Digit Student PIN *'}
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={isEditing ? 'Leave blank to keep PIN' : 'Enter 4 digits'}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant font-mono focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
                <span className="font-body text-xs text-on-surface-variant">
                  Masked for privacy. Never shown in management tables.
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Full Name (Real Name)
                </span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter student full legal name"
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Age
                </span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 7"
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Personal Email (optional)
              </span>
              <input
                type="email"
                value={personalEmail}
                onChange={(e) => setPersonalEmail(e.target.value)}
                placeholder="e.g. parent.or.student@gmail.com"
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
              <span className="font-body text-xs text-on-surface-variant">
                Used by Admin to send a new PIN if the student forgets their PIN.
              </span>
            </label>
          </section>

          {/* Learning Level & Individual Goals */}
          <section className="flex flex-col gap-4 pt-6 border-t border-outline-variant">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Learning Level &amp; Individual Goals
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Learning Level
                </span>
                <select
                  value={learningLevel}
                  onChange={(e) => setLearningLevel(e.target.value as LearningLevel)}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
                >
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Daily Word Goal (optional)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={dailyGoalWords}
                  onChange={(e) => setDailyGoalWords(e.target.value)}
                  placeholder="e.g. 5"
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Individual Learning Goals
              </span>
              <textarea
                rows={3}
                value={individualGoals}
                onChange={(e) => setIndividualGoals(e.target.value)}
                placeholder="e.g. Produce clear initial /s/ and /θ/ sounds in single words (one goal per line)"
                className="p-4 rounded-xl border border-outline-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
              <span className="font-body text-xs text-on-surface-variant">
                Shown in the student&apos;s progress dashboard and generated PDF reports.
              </span>
            </label>
          </section>

          {/* Profile Badge Colour */}
          <section className="flex flex-col gap-4 pt-6 border-t border-outline-variant">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Profile Badge Colour
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {AVATAR_KEYS.map((key) => {
                const selected = avatar === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAvatar(key)}
                    className={`flex flex-col items-center gap-2 p-4 rounded-2xl border-2 transition-colors cursor-pointer ${
                      selected
                        ? 'border-primary bg-primary-container/35'
                        : 'border-outline-variant hover:border-primary'
                    }`}
                  >
                    <AvatarImage
                      avatar={key}
                      alt={name.trim() || 'Student'}
                      sizeClass="w-16 h-16"
                    />
                    <span className="font-headline font-bold text-sm text-on-surface">
                      {AVATAR_META[key].label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Learner Accessibility Preferences */}
          <section className="flex flex-col gap-4 pt-6 border-t border-outline-variant">
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Learner Accessibility Preferences
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">Text Size</span>
                <select
                  value={textSize}
                  onChange={(e) => {
                    const next = e.target.value as TextSizePref;
                    setTextSize(next);
                    setFontScale(next === 'Standard' ? 1.0 : next === 'Extra Large' ? 1.28 : 1.125);
                  }}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
                >
                  <option value="Standard">Standard</option>
                  <option value="Large (Recommended)">Large (Recommended)</option>
                  <option value="Extra Large">Extra Large</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Preferred Audio Speed
                </span>
                <select
                  value={audioSpeed}
                  onChange={(e) => setAudioSpeed(e.target.value as AudioSpeedPref)}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
                >
                  <option value="Slow & Clear (0.85x)">Slow &amp; Clear (0.85x)</option>
                  <option value="Normal Pace (1.0x)">Normal Pace (1.0x)</option>
                  <option value="Gentle Pitch + Slow">Gentle Pitch + Slow</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Preferred Audio Mode
                </span>
                <select
                  value={preferredAudioMode}
                  onChange={(e) => setPreferredAudioMode(e.target.value as PreferredAudioMode)}
                  className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
                >
                  <option value="BOTH">Both (Reference Audio + Text-to-Speech)</option>
                  <option value="REFERENCE_AUDIO">Reference Audio Only</option>
                  <option value="TEXT_TO_SPEECH">Text-to-Speech Only</option>
                </select>
              </label>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-body font-semibold text-sm text-on-surface">
                    Font Scale
                  </span>
                  <span className="font-mono text-xs font-bold text-primary tabular-nums">
                    {Math.round(fontScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.5}
                  step={0.05}
                  value={fontScale}
                  onChange={(e) => {
                    const scale = Number(e.target.value);
                    setFontScale(scale);
                    setTextSize(
                      scale <= 1.05
                        ? 'Standard'
                        : scale >= 1.25
                          ? 'Extra Large'
                          : 'Large (Recommended)',
                    );
                  }}
                  className="w-full min-h-[48px] accent-primary cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-1">
              <label className="flex items-center justify-between p-4 rounded-2xl bg-surface-container-low cursor-pointer">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Sound Enabled
                </span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                  className="w-5 h-5 rounded text-primary focus:ring-primary"
                />
              </label>
              <label className="flex items-center justify-between p-4 rounded-2xl bg-surface-container-low cursor-pointer">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Text-to-Speech
                </span>
                <input
                  type="checkbox"
                  checked={textToSpeechEnabled}
                  onChange={(e) => setTextToSpeechEnabled(e.target.checked)}
                  className="w-5 h-5 rounded text-primary focus:ring-primary"
                />
              </label>
              <label className="flex items-center justify-between p-4 rounded-2xl bg-surface-container-low cursor-pointer">
                <span className="font-body font-semibold text-sm text-on-surface">
                  High-Contrast
                </span>
                <input
                  type="checkbox"
                  checked={highContrast}
                  onChange={(e) => setHighContrast(e.target.checked)}
                  className="w-5 h-5 rounded text-primary focus:ring-primary"
                />
              </label>
              <label className="flex items-center justify-between p-4 rounded-2xl bg-surface-container-low cursor-pointer">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Reduced Motion
                </span>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                  className="w-5 h-5 rounded text-primary focus:ring-primary"
                />
              </label>
            </div>
          </section>

          <footer className="flex flex-wrap items-center justify-end gap-3 pt-6 border-t border-outline-variant">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-full bg-primary-container text-on-primary-container font-headline font-bold text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center min-h-[48px] px-8 rounded-full bg-primary text-on-primary shadow-sm font-headline font-bold text-sm hover:opacity-95 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </footer>
        </form>
      </main>
    </div>
  );
}
