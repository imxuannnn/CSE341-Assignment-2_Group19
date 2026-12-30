import type { StudentProfile } from '../types.ts';

export type AttemptStatus = 'Pending Sync' | 'Recorded' | 'Submitted' | 'Failed';

export type AssessmentStatus =
  | 'Pending Assessment'
  | 'Assessed'
  | 'Inconclusive'
  | 'Failed'
  | 'Not Assessed';

export type SyncStatus = 'PENDING' | 'SYNCED' | 'FAILED';

export type SupportedAudioMimeType =
  | 'audio/wav'
  | 'audio/x-wav'
  | 'audio/webm'
  | 'audio/mp4'
  | 'audio/ogg';

export type AudioFileExtension = 'wav' | 'webm' | 'm4a' | 'ogg';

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

export type AudioValidationErrorCode =
  | 'AUDIO_MISSING'
  | 'AUDIO_TOO_SMALL'
  | 'AUDIO_TOO_LARGE'
  | 'UNSUPPORTED_AUDIO_FORMAT'
  | 'INVALID_WAV_HEADER'
  | 'AUDIO_TOO_SHORT'
  | 'AUDIO_TOO_LONG'
  | 'AUDIO_NEAR_SILENT';

export interface WavInspectionResult {
  durationMs: number;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  rmsAmplitude: number | null;
  isNearSilent: boolean;
}

export interface ValidatedAudioBuffer {
  normalizedMimeType: SupportedAudioMimeType;
  extension: AudioFileExtension;
  sizeBytes: number;
  isWav: boolean;
  durationMs: number | null;
  rmsAmplitude: number | null;
  isNearSilent: boolean;
}

export interface StoredRecordingResult extends ValidatedAudioBuffer {
  audioUrl: string;
  recordingRef: string;
  storageBackend: 'supabase' | 'local';
}

export interface CreatePendingAttemptInput {
  id?: string;
  clientAttemptId?: string | null;
  studentId: string;
  activityId: string;
  word: string;
  targetText: string;
  targetPhonemes?: string | string[] | null;
  locale?: string;
  spokenText?: string;
  audioUrl?: string | null;
  recordingRef?: string | null;
  audioMimeType?: string | null;
  durationMs?: number | null;
  attemptStatus?: AttemptStatus;
  syncStatus?: SyncStatus;
  clarityLabel?: string;
  feedbackMessage?: string;
  encouragementTip?: string;
  recordedAt?: Date;
  submittedAt?: Date | null;
  lastSyncedAt?: Date | null;
}

export interface MarkAssessedInput {
  spokenText?: string;
  accuracyScore: number;
  fluencyScore?: number | null;
  completenessScore?: number | null;
  pronunciationScore?: number | null;
  wordScores?: WordScoreDto[];
  phonemeScores?: PhonemeScoreDto[];
  clarityLabel: string;
  feedbackMessage: string;
  encouragementTip: string;
  feedbackCode?: string | null;
  starsEarned: number;
  aiProvider: string;
  providerVersion?: string | null;
  rawSummary?: Record<string, unknown> | null;
  assessedAt?: Date;
  lastSyncedAt?: Date | null;
}

export interface MarkInconclusiveInput {
  spokenText?: string;
  clarityLabel: string;
  feedbackMessage: string;
  encouragementTip: string;
  feedbackCode?: string | null;
  starsEarned?: number;
  aiProvider?: string | null;
  providerVersion?: string | null;
  wordScores?: WordScoreDto[];
  phonemeScores?: PhonemeScoreDto[];
  rawSummary?: Record<string, unknown> | null;
  errorMessage?: string | null;
  assessedAt?: Date;
  lastSyncedAt?: Date | null;
}

export interface MarkFailedInput {
  attemptStatus?: AttemptStatus;
  syncStatus?: SyncStatus;
  clarityLabel?: string;
  feedbackMessage?: string;
  encouragementTip?: string;
  feedbackCode?: string | null;
  aiProvider?: string | null;
  providerVersion?: string | null;
  rawSummary?: Record<string, unknown> | null;
  errorMessage: string;
  assessedAt?: Date;
}

export interface ListStudentAttemptsOptions {
  activityId?: string;
  assessmentStatus?: AssessmentStatus;
  limit?: number;
  offset?: number;
}
