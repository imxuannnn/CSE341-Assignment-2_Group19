export type UserRole = 'Administrator' | 'Teacher' | 'Student';
export type AccountStatus = 'Active' | 'Inactive' | 'Pending';
export type AvatarKey = 'amina' | 'daniel' | 'mei' | 'farhan';
export type TextSizePref = 'Standard' | 'Large (Recommended)' | 'Extra Large';
export type AudioSpeedPref = 'Slow & Clear (0.85x)' | 'Normal Pace (1.0x)' | 'Gentle Pitch + Slow';
export type PreferredAudioMode = 'REFERENCE_AUDIO' | 'TEXT_TO_SPEECH' | 'BOTH';
export type StudentAccessMethod = 'PICTURE_PIN' | 'TEACHER_ASSISTED';
export type LearningLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
export type LessonPlanStatus = 'DRAFT' | 'PUBLISHED';

export interface StaffUser {
  id: string;
  name: string;
  displayName?: string;
  personalEmail?: string;
  email: string;
  role: 'Administrator' | 'Teacher';
  status: AccountStatus;
  assignedClassIds: string[];
  registeredAt: string;
}

export interface StudentPreferences {
  textSize: TextSizePref;
  audioSpeed: AudioSpeedPref;
  soundEnabled: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  textToSpeechEnabled: boolean;
  preferredAudioMode: PreferredAudioMode;
  fontScale: number;
}

export interface StudentProfile {
  id: string;
  studentId: string;
  name: string;
  fullName?: string;
  age?: number | null;
  classId: string;
  avatar: AvatarKey;
  pinSet: boolean;
  personalEmail?: string;
  guardianContact: string;
  teacherNotes: string;
  learningLevel: LearningLevel;
  individualGoals: string;
  accessMethod: StudentAccessMethod;
  stars: number;
  badges: string[];
  dailyGoalWords: number;
  wordsCompletedToday: number;
  currentStreak: number;
  longestStreak: number;
  lastGoalCompletedDate: string;
  lastAccessedAt: string;
  preferences: StudentPreferences;
}

export interface StudentDirectoryEntry {
  id: string;
  studentId: string;
  name: string;
  avatar: AvatarKey;
  classId: string;
  className: string;
  pinSet: boolean;
}

export interface Classroom {
  id: string;
  classCode: string;
  name: string;
  teacherId: string;
  classType: string;
  createdAt: string;
}

export interface LearningActivity {
  id: string;
  word: string;
  category: string;
  phonetic: string;
  articulationTip: string;
  exampleSentence: string;
  classIds: string[];
  createdBy: string;
}

export interface PracticeAttempt {
  id: string;
  studentId: string;
  activityId: string;
  word: string;
  spokenText: string;
  feedbackMessage: string;
  encouragementTip: string;
  clarityLabel: string;
  starsEarned: number;
  createdAt: string;
}

export interface ActivityLogEntry {
  id: string;
  account: string;
  action: string;
  timestamp: string;
}

export interface PermissionRow {
  id: string;
  capability: string;
  admin: boolean;
  teacher: boolean;
  student: boolean;
}

export interface AuthSession {
  token: string;
  role: UserRole;
  userId: string;
  name: string;
  email?: string;
  accessMethod?: StudentAccessMethod;
  assistedBy?: string;
  studentProfile?: StudentProfile;
}
export type AttemptStatus = 'Pending Sync' | 'Recorded' | 'Submitted' | 'Failed';

export type AssessmentStatus =
  | 'Pending Assessment'
  | 'Assessed'
  | 'Inconclusive'
  | 'Failed'
  | 'Not Assessed';

export type SyncStatus = 'PENDING' | 'SYNCED' | 'FAILED';

export interface PhonemeScoreDto {
  phoneme: string;
  accuracyScore: number | null;
  targetPhoneme?: string;
  offsetMs?: number;
  durationMs?: number;
}

export interface WordScoreDto {
  word: string;
  accuracyScore: number | null;
  errorType?: string;
  phonemes?: PhonemeScoreDto[];
}

export interface StudentFeedbackDto {
  clarityLabel: string;
  feedbackMessage: string;
  encouragementTip: string;
  feedbackCode: string | null;
  starsEarned: number;
  canRetry: boolean;
  focusPhonemes?: string[];
}

export interface AssessmentAttemptResponseDto {
  attemptId: string;
  clientAttemptId: string | null;
  studentId: string;
  activityId: string;
  targetText: string;
  targetPhonemes: string[];
  locale: string;
  spokenText: string;
  attemptStatus: AttemptStatus;
  assessmentStatus: AssessmentStatus;
  syncStatus: SyncStatus;
  audioUrl: string | null;
  audioMimeType: string | null;
  durationMs: number | null;
  accuracyScore: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  pronunciationScore: number | null;
  wordScores: WordScoreDto[];
  phonemeScores: PhonemeScoreDto[];
  feedback: StudentFeedbackDto;
  aiProvider: string | null;
  providerVersion: string | null;
  recordedAt: string;
  submittedAt: string | null;
  assessedAt: string | null;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  idempotentReplay?: boolean;
  student?: StudentProfile;
}

// --- Pronunciation Content & Learning Activity Engine ---
// Keep in sync with backend/src/types.ts (this repo has no shared types package).
export type LessonActivityType = 'WORD' | 'PHONEME' | 'MINIMAL_PAIR' | 'SENTENCE';
export type DifficultyLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

export interface PronunciationTarget {
  id: string;
  lessonActivityId: string;
  targetText: string;
  phonemes: string[];
  /** Mouth & tongue placement guidance shown to the student. */
  articulationGuidance: string;
  /** Optional picture of the mouth position ('' when none). */
  articulationImageUrl: string;
  /** Optional short clip showing how to say the target ('' when none). */
  referenceVideoUrl: string;
  /** Backup video link (YouTube, Google Drive or direct file; online only), '' when none. */
  referenceVideoLink: string;
  orderIndex: number;
}

/** Teacher view of a lesson activity. `targets` is only present on detail responses. */
export interface LessonActivity {
  id: string;
  title: string;
  description: string;
  activityType: LessonActivityType;
  difficultyLevel: DifficultyLevel;
  isPublished: boolean;
  publishedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  classIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  targetCount: number;
  targets?: PronunciationTarget[];
}

/** Student view: published content only, no authoring metadata. */
export interface StudentLessonActivity {
  id: string;
  title: string;
  description: string;
  activityType: LessonActivityType;
  difficultyLevel: DifficultyLevel;
  updatedAt: string;
  targetCount: number;
  targets?: PronunciationTarget[];
}

/** Error body returned by every pronunciation endpoint. */
export interface ApiErrorBody {
  error: string;
  fields?: Record<string, string>;
}
