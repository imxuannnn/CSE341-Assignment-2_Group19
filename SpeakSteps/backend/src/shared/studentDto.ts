import type { Student as PrismaStudent } from '../generated/prisma/client.ts';
import type {
  AudioSpeedPref,
  AvatarKey,
  LearningLevel,
  PreferredAudioMode,
  StudentAccessMethod,
  StudentProfile,
  TextSizePref,
} from '../types.ts';

export const VALID_AVATARS: readonly AvatarKey[] = ['amina', 'daniel', 'mei', 'farhan'];
export const VALID_TEXT_SIZES: readonly TextSizePref[] = [
  'Standard',
  'Large (Recommended)',
  'Extra Large',
];
export const VALID_AUDIO_SPEEDS: readonly AudioSpeedPref[] = [
  'Slow & Clear (0.85x)',
  'Normal Pace (1.0x)',
  'Gentle Pitch + Slow',
];
export const VALID_AUDIO_MODES: readonly PreferredAudioMode[] = [
  'REFERENCE_AUDIO',
  'TEXT_TO_SPEECH',
  'BOTH',
];
export const VALID_ACCESS_METHODS: readonly StudentAccessMethod[] = [
  'PICTURE_PIN',
  'TEACHER_ASSISTED',
];
export const VALID_LEARNING_LEVELS: readonly LearningLevel[] = [
  'BEGINNER',
  'INTERMEDIATE',
  'ADVANCED',
];

export const DEFAULT_DAILY_GOAL_WORDS = 3;

export function clampFontScale(value: unknown, textSize: TextSizePref): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(num) && num >= 0.85 && num <= 1.5) {
    return Math.round(num * 1000) / 1000;
  }
  if (textSize === 'Standard') return 1.0;
  if (textSize === 'Extra Large') return 1.28;
  return 1.125;
}

/** Local calendar date key (YYYY-MM-DD) used for daily-goal resets and continuous day streaks. */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(date: Date = new Date()): string {
  const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return getLocalDateKey(prev);
}

export interface DailyGoalProgressState {
  dailyGoalWords: number;
  wordsCompletedToday: number;
  dailyGoalDate: string;
  currentStreak: number;
  longestStreak: number;
  lastGoalCompletedDate: string;
}

/**
 * Computes effective daily progress and continuous streak for display:
 * - Resets `wordsCompletedToday` to 0 when `dailyGoalDate` is not today.
 * - Resets `currentStreak` to 0 when `lastGoalCompletedDate` is older than yesterday.
 */
export function computeEffectiveDailyGoalState(
  student: Pick<
    PrismaStudent,
    | 'dailyGoalWords'
    | 'wordsCompletedToday'
    | 'dailyGoalDate'
    | 'currentStreak'
    | 'longestStreak'
    | 'lastGoalCompletedDate'
  >,
  now: Date = new Date(),
): DailyGoalProgressState {
  const today = getLocalDateKey(now);
  const yesterday = getPreviousDateKey(now);
  const dailyGoalWords =
    student.dailyGoalWords > 0 ? student.dailyGoalWords : DEFAULT_DAILY_GOAL_WORDS;
  const wordsCompletedToday = student.dailyGoalDate === today ? student.wordsCompletedToday : 0;
  const lastCompleted = student.lastGoalCompletedDate || '';
  const streakActive = lastCompleted === today || lastCompleted === yesterday;
  const currentStreak = streakActive ? Math.max(0, student.currentStreak) : 0;
  const longestStreak = Math.max(student.longestStreak || 0, currentStreak);

  return {
    dailyGoalWords,
    wordsCompletedToday,
    dailyGoalDate: today,
    currentStreak,
    longestStreak,
    lastGoalCompletedDate: lastCompleted,
  };
}

/**
 * Advances today's completed word count by 1 and updates continuous daily-goal streak
 * the moment the student reaches their daily goal for today.
 */
export function advanceDailyGoalProgress(
  student: Pick<
    PrismaStudent,
    | 'dailyGoalWords'
    | 'wordsCompletedToday'
    | 'dailyGoalDate'
    | 'currentStreak'
    | 'longestStreak'
    | 'lastGoalCompletedDate'
  >,
  now: Date = new Date(),
): DailyGoalProgressState {
  const today = getLocalDateKey(now);
  const yesterday = getPreviousDateKey(now);
  const current = computeEffectiveDailyGoalState(student, now);
  const nextWordsToday = current.wordsCompletedToday + 1;

  let nextStreak = current.currentStreak;
  let nextLongest = current.longestStreak;
  let nextLastCompleted = current.lastGoalCompletedDate;

  if (nextWordsToday >= current.dailyGoalWords && nextLastCompleted !== today) {
    nextStreak = nextLastCompleted === yesterday ? current.currentStreak + 1 : 1;
    nextLongest = Math.max(nextLongest, nextStreak);
    nextLastCompleted = today;
  }

  return {
    dailyGoalWords: current.dailyGoalWords,
    wordsCompletedToday: nextWordsToday,
    dailyGoalDate: today,
    currentStreak: nextStreak,
    longestStreak: nextLongest,
    lastGoalCompletedDate: nextLastCompleted,
  };
}

export function toStudentDto(student: PrismaStudent, now: Date = new Date()): StudentProfile {
  const avatar: AvatarKey = VALID_AVATARS.includes(student.avatar as AvatarKey)
    ? (student.avatar as AvatarKey)
    : 'amina';
  const textSize: TextSizePref = VALID_TEXT_SIZES.includes(student.prefTextSize as TextSizePref)
    ? (student.prefTextSize as TextSizePref)
    : 'Large (Recommended)';
  const audioSpeed: AudioSpeedPref = VALID_AUDIO_SPEEDS.includes(
    student.prefAudioSpeed as AudioSpeedPref,
  )
    ? (student.prefAudioSpeed as AudioSpeedPref)
    : 'Slow & Clear (0.85x)';
  const preferredAudioMode: PreferredAudioMode = VALID_AUDIO_MODES.includes(
    student.prefAudioMode as PreferredAudioMode,
  )
    ? (student.prefAudioMode as PreferredAudioMode)
    : 'BOTH';
  const learningLevel: LearningLevel = VALID_LEARNING_LEVELS.includes(
    student.learningLevel as LearningLevel,
  )
    ? (student.learningLevel as LearningLevel)
    : 'BEGINNER';
  const accessMethod: StudentAccessMethod = VALID_ACCESS_METHODS.includes(
    student.accessMethod as StudentAccessMethod,
  )
    ? (student.accessMethod as StudentAccessMethod)
    : 'PICTURE_PIN';

  const daily = computeEffectiveDailyGoalState(student, now);

  return {
    id: student.id,
    studentId: student.studentId,
    name: student.name,
    fullName: student.fullName || '',
    age: student.age ?? null,
    classId: student.classId,
    avatar,
    pinSet: student.pinSet,
    personalEmail: student.personalEmail || '',
    guardianContact: student.guardianContact,
    teacherNotes: student.teacherNotes,
    learningLevel,
    individualGoals: student.individualGoals || '',
    accessMethod,
    stars: student.stars,
    badges: student.badges,
    dailyGoalWords: daily.dailyGoalWords,
    wordsCompletedToday: daily.wordsCompletedToday,
    currentStreak: daily.currentStreak,
    longestStreak: daily.longestStreak,
    lastGoalCompletedDate: daily.lastGoalCompletedDate,
    lastAccessedAt: student.lastAccessedAt.toISOString(),
    preferences: {
      textSize,
      audioSpeed,
      soundEnabled: student.prefSoundEnabled,
      highContrast: student.prefHighContrast,
      reducedMotion: student.prefReducedMotion,
      textToSpeechEnabled: student.prefTextToSpeech ?? true,
      preferredAudioMode,
      fontScale: clampFontScale(student.prefFontScale, textSize),
    },
  };
}
