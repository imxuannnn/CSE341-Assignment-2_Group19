import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '../generated/prisma/client.ts';
import { getPrisma } from '../lib/prisma.ts';
import type { StudentProfile } from '../types.ts';
import type {
  AssessmentAttemptResponseDto,
  AssessmentStatus,
  AttemptStatus,
  CreatePendingAttemptInput,
  ListStudentAttemptsOptions,
  MarkAssessedInput,
  MarkFailedInput,
  MarkInconclusiveInput,
  PhonemeScoreDto,
  SyncStatus,
  WordScoreDto,
} from './assessment.types.ts';

export type PracticeAttemptWithResult = Prisma.PracticeAttemptGetPayload<{
  include: { assessmentResult: true };
}>;

const VALID_ATTEMPT_STATUSES: ReadonlySet<string> = new Set<AttemptStatus>([
  'Pending Sync',
  'Recorded',
  'Submitted',
  'Failed',
]);

const VALID_ASSESSMENT_STATUSES: ReadonlySet<string> = new Set<AssessmentStatus>([
  'Pending Assessment',
  'Assessed',
  'Inconclusive',
  'Failed',
  'Not Assessed',
]);

const VALID_SYNC_STATUSES: ReadonlySet<string> = new Set<SyncStatus>([
  'PENDING',
  'SYNCED',
  'FAILED',
]);

function toJsonInput(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.DbNull;
  return value as Prisma.InputJsonValue;
}

function parsePhonemeList(raw: string | string[] | null | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => item.trim()).filter(Boolean);
  }
  return raw
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatPhonemesForDb(raw: string | string[] | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) {
    const cleaned = raw.map((item) => item.trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned.join(' ') : null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toWordScoreDtoArray(raw: unknown): WordScoreDto[] {
  if (!Array.isArray(raw)) return [];
  const items: WordScoreDto[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const word = typeof obj.word === 'string' ? obj.word : '';
    if (!word) continue;
    const accuracyScore =
      typeof obj.accuracyScore === 'number' && Number.isFinite(obj.accuracyScore)
        ? obj.accuracyScore
        : null;
    const errorType = typeof obj.errorType === 'string' ? obj.errorType : undefined;
    const phonemes = Array.isArray(obj.phonemes)
      ? toPhonemeScoreDtoArray(obj.phonemes)
      : undefined;
    items.push({
      word,
      accuracyScore,
      ...(errorType !== undefined ? { errorType } : {}),
      ...(phonemes !== undefined ? { phonemes } : {}),
    });
  }
  return items;
}

function toPhonemeScoreDtoArray(raw: unknown): PhonemeScoreDto[] {
  if (!Array.isArray(raw)) return [];
  const items: PhonemeScoreDto[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const phoneme = typeof obj.phoneme === 'string' ? obj.phoneme : '';
    if (!phoneme) continue;
    const accuracyScore =
      typeof obj.accuracyScore === 'number' && Number.isFinite(obj.accuracyScore)
        ? obj.accuracyScore
        : null;
    const targetPhoneme =
      typeof obj.targetPhoneme === 'string' ? obj.targetPhoneme : undefined;
    const offsetMs =
      typeof obj.offsetMs === 'number' && Number.isFinite(obj.offsetMs)
        ? obj.offsetMs
        : undefined;
    const durationMs =
      typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs)
        ? obj.durationMs
        : undefined;
    items.push({
      phoneme,
      accuracyScore,
      ...(targetPhoneme !== undefined ? { targetPhoneme } : {}),
      ...(offsetMs !== undefined ? { offsetMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
    });
  }
  return items;
}

function coerceAttemptStatus(value: string): AttemptStatus {
  return VALID_ATTEMPT_STATUSES.has(value) ? (value as AttemptStatus) : 'Submitted';
}

function coerceAssessmentStatus(value: string): AssessmentStatus {
  return VALID_ASSESSMENT_STATUSES.has(value) ? (value as AssessmentStatus) : 'Not Assessed';
}

function coerceSyncStatus(value: string): SyncStatus {
  return VALID_SYNC_STATUSES.has(value) ? (value as SyncStatus) : 'SYNCED';
}

export function toAssessmentAttemptResponseDto(
  record: PracticeAttemptWithResult,
  extras?: {
    idempotentReplay?: boolean;
    student?: StudentProfile;
    focusPhonemes?: string[];
  },
): AssessmentAttemptResponseDto {
  const result = record.assessmentResult;
  const wordScores = toWordScoreDtoArray(record.wordScores ?? result?.wordScores);
  const phonemeScores = toPhonemeScoreDtoArray(record.phonemeScores ?? result?.phonemeScores);
  const assessmentStatus = coerceAssessmentStatus(
    result?.assessmentStatus ?? record.assessmentStatus,
  );
  const focusPhonemes =
    extras?.focusPhonemes ??
    phonemeScores
      .filter((p) => p.accuracyScore !== null && p.accuracyScore < 70)
      .map((p) => p.phoneme);

  return {
    attemptId: record.id,
    clientAttemptId: record.clientAttemptId,
    studentId: record.studentId,
    activityId: record.activityId,
    targetText: record.targetText ?? record.word,
    targetPhonemes: parsePhonemeList(record.targetPhonemes),
    locale: record.locale,
    spokenText: record.spokenText,
    attemptStatus: coerceAttemptStatus(record.attemptStatus),
    assessmentStatus,
    syncStatus: coerceSyncStatus(record.syncStatus),
    audioUrl: record.audioUrl,
    audioMimeType: record.audioMimeType,
    durationMs: record.durationMs,
    accuracyScore: record.accuracyScore ?? result?.overallAccuracy ?? null,
    fluencyScore: record.fluencyScore ?? result?.fluencyScore ?? null,
    completenessScore: record.completenessScore ?? result?.completenessScore ?? null,
    pronunciationScore: record.pronunciationScore ?? result?.pronunciationScore ?? null,
    wordScores,
    phonemeScores,
    feedback: {
      clarityLabel: record.clarityLabel,
      feedbackMessage: record.feedbackMessage,
      encouragementTip: record.encouragementTip,
      feedbackCode: record.feedbackCode ?? result?.feedbackCode ?? null,
      starsEarned: record.starsEarned,
      canRetry: assessmentStatus !== 'Assessed' || (record.accuracyScore ?? 0) < 100,
      ...(focusPhonemes.length > 0 ? { focusPhonemes } : {}),
    },
    aiProvider: record.aiProvider ?? result?.provider ?? null,
    providerVersion: record.providerVersion ?? result?.providerVersion ?? null,
    recordedAt: record.recordedAt.toISOString(),
    submittedAt: record.submittedAt ? record.submittedAt.toISOString() : null,
    assessedAt: (record.assessedAt ?? result?.assessedAt)?.toISOString() ?? null,
    lastSyncedAt: record.lastSyncedAt ? record.lastSyncedAt.toISOString() : null,
    errorMessage: record.errorMessage,
    ...(extras?.idempotentReplay !== undefined
      ? { idempotentReplay: extras.idempotentReplay }
      : {}),
    ...(extras?.student !== undefined ? { student: extras.student } : {}),
  };
}

export interface AssessmentRepository {
  findByClientAttemptId(
    clientAttemptId: string,
    studentId?: string,
  ): Promise<PracticeAttemptWithResult | null>;
  createPendingAttempt(input: CreatePendingAttemptInput): Promise<PracticeAttemptWithResult>;
  markAssessed(attemptId: string, input: MarkAssessedInput): Promise<PracticeAttemptWithResult>;
  markInconclusive(
    attemptId: string,
    input: MarkInconclusiveInput,
  ): Promise<PracticeAttemptWithResult>;
  markFailed(attemptId: string, input: MarkFailedInput): Promise<PracticeAttemptWithResult>;
  findAttemptByIdForStudent(
    attemptId: string,
    studentId: string,
  ): Promise<PracticeAttemptWithResult | null>;
  listStudentAttempts(
    studentId: string,
    options?: ListStudentAttemptsOptions,
  ): Promise<PracticeAttemptWithResult[]>;
}

export function createAssessmentRepository(deps?: {
  getPrismaClient?: () => PrismaClient;
}): AssessmentRepository {
  const resolvePrisma = deps?.getPrismaClient ?? getPrisma;

  return {
    async findByClientAttemptId(clientAttemptId, studentId) {
      const trimmed = clientAttemptId.trim();
      if (!trimmed) return null;

      const prisma = resolvePrisma();
      const record = await prisma.practiceAttempt.findUnique({
        where: { clientAttemptId: trimmed },
        include: { assessmentResult: true },
      });

      if (record && studentId && record.studentId !== studentId) {
        throw new Error('clientAttemptId belongs to another student.');
      }

      return record;
    },

    async createPendingAttempt(input) {
      const prisma = resolvePrisma();
      const now = new Date();
      const trimmedClientId = input.clientAttemptId?.trim() || null;

      return prisma.practiceAttempt.create({
        data: {
          id: input.id || `att-${crypto.randomUUID()}`,
          clientAttemptId: trimmedClientId,
          studentId: input.studentId,
          activityId: input.activityId,
          word: input.word || input.targetText,
          targetText: input.targetText,
          targetPhonemes: formatPhonemesForDb(input.targetPhonemes),
          locale: input.locale ?? 'en-US',
          spokenText: input.spokenText ?? '',
          audioUrl: input.audioUrl ?? null,
          recordingRef: input.recordingRef ?? null,
          audioMimeType: input.audioMimeType ?? null,
          durationMs: input.durationMs ?? null,
          attemptStatus: input.attemptStatus ?? 'Submitted',
          assessmentStatus: 'Pending Assessment',
          syncStatus: input.syncStatus ?? 'SYNCED',
          clarityLabel: input.clarityLabel ?? 'Checking Pronunciation...',
          feedbackMessage: input.feedbackMessage ?? 'Evaluating your recording...',
          encouragementTip: input.encouragementTip ?? '',
          starsEarned: 0,
          recordedAt: input.recordedAt ?? now,
          submittedAt: input.submittedAt === undefined ? now : input.submittedAt,
          lastSyncedAt: input.lastSyncedAt === undefined ? now : input.lastSyncedAt,
        },
        include: { assessmentResult: true },
      });
    },

    async markAssessed(attemptId, input) {
      const prisma = resolvePrisma();
      const assessedAt = input.assessedAt ?? new Date();

      return prisma.$transaction(async (tx) => {
        const existing = await tx.practiceAttempt.findUnique({
          where: { id: attemptId },
          select: { id: true, studentId: true },
        });
        if (!existing) {
          throw new Error(`Practice attempt "${attemptId}" not found.`);
        }

        const wordScoresJson = toJsonInput(input.wordScores ?? []);
        const phonemeScoresJson = toJsonInput(input.phonemeScores ?? []);
        const rawSummaryJson = toJsonInput(input.rawSummary);

        await tx.assessmentResult.upsert({
          where: { attemptId },
          update: {
            studentId: existing.studentId,
            provider: input.aiProvider,
            providerVersion: input.providerVersion ?? null,
            overallAccuracy: input.accuracyScore,
            fluencyScore: input.fluencyScore ?? null,
            completenessScore: input.completenessScore ?? null,
            pronunciationScore: input.pronunciationScore ?? null,
            assessmentStatus: 'Assessed',
            feedbackCode: input.feedbackCode ?? null,
            wordScores: wordScoresJson,
            phonemeScores: phonemeScoresJson,
            rawSummary: rawSummaryJson,
            assessedAt,
          },
          create: {
            attemptId,
            studentId: existing.studentId,
            provider: input.aiProvider,
            providerVersion: input.providerVersion ?? null,
            overallAccuracy: input.accuracyScore,
            fluencyScore: input.fluencyScore ?? null,
            completenessScore: input.completenessScore ?? null,
            pronunciationScore: input.pronunciationScore ?? null,
            assessmentStatus: 'Assessed',
            feedbackCode: input.feedbackCode ?? null,
            wordScores: wordScoresJson,
            phonemeScores: phonemeScoresJson,
            rawSummary: rawSummaryJson,
            assessedAt,
          },
        });

        return tx.practiceAttempt.update({
          where: { id: attemptId },
          data: {
            attemptStatus: 'Submitted',
            assessmentStatus: 'Assessed',
            syncStatus: 'SYNCED',
            ...(input.spokenText !== undefined ? { spokenText: input.spokenText } : {}),
            accuracyScore: input.accuracyScore,
            fluencyScore: input.fluencyScore ?? null,
            completenessScore: input.completenessScore ?? null,
            pronunciationScore: input.pronunciationScore ?? null,
            wordScores: wordScoresJson,
            phonemeScores: phonemeScoresJson,
            clarityLabel: input.clarityLabel,
            feedbackMessage: input.feedbackMessage,
            encouragementTip: input.encouragementTip,
            feedbackCode: input.feedbackCode ?? null,
            starsEarned: input.starsEarned,
            aiProvider: input.aiProvider,
            providerVersion: input.providerVersion ?? null,
            assessedAt,
            lastSyncedAt: input.lastSyncedAt === undefined ? assessedAt : input.lastSyncedAt,
            errorMessage: null,
          },
          include: { assessmentResult: true },
        });
      });
    },

    async markInconclusive(attemptId, input) {
      const prisma = resolvePrisma();
      const assessedAt = input.assessedAt ?? new Date();

      return prisma.$transaction(async (tx) => {
        const existing = await tx.practiceAttempt.findUnique({
          where: { id: attemptId },
          select: { id: true, studentId: true },
        });
        if (!existing) {
          throw new Error(`Practice attempt "${attemptId}" not found.`);
        }

        const wordScoresJson = toJsonInput(input.wordScores ?? []);
        const phonemeScoresJson = toJsonInput(input.phonemeScores ?? []);
        const rawSummaryJson = toJsonInput(input.rawSummary);

        if (input.aiProvider) {
          await tx.assessmentResult.upsert({
            where: { attemptId },
            update: {
              studentId: existing.studentId,
              provider: input.aiProvider,
              providerVersion: input.providerVersion ?? null,
              overallAccuracy: null,
              fluencyScore: null,
              completenessScore: null,
              pronunciationScore: null,
              assessmentStatus: 'Inconclusive',
              feedbackCode: input.feedbackCode ?? null,
              wordScores: wordScoresJson,
              phonemeScores: phonemeScoresJson,
              rawSummary: rawSummaryJson,
              assessedAt,
            },
            create: {
              attemptId,
              studentId: existing.studentId,
              provider: input.aiProvider,
              providerVersion: input.providerVersion ?? null,
              overallAccuracy: null,
              fluencyScore: null,
              completenessScore: null,
              pronunciationScore: null,
              assessmentStatus: 'Inconclusive',
              feedbackCode: input.feedbackCode ?? null,
              wordScores: wordScoresJson,
              phonemeScores: phonemeScoresJson,
              rawSummary: rawSummaryJson,
              assessedAt,
            },
          });
        }

        return tx.practiceAttempt.update({
          where: { id: attemptId },
          data: {
            attemptStatus: 'Submitted',
            assessmentStatus: 'Inconclusive',
            syncStatus: 'SYNCED',
            ...(input.spokenText !== undefined ? { spokenText: input.spokenText } : {}),
            accuracyScore: null,
            fluencyScore: null,
            completenessScore: null,
            pronunciationScore: null,
            wordScores: wordScoresJson,
            phonemeScores: phonemeScoresJson,
            clarityLabel: input.clarityLabel,
            feedbackMessage: input.feedbackMessage,
            encouragementTip: input.encouragementTip,
            feedbackCode: input.feedbackCode ?? null,
            starsEarned: input.starsEarned ?? 0,
            aiProvider: input.aiProvider ?? null,
            providerVersion: input.providerVersion ?? null,
            assessedAt,
            lastSyncedAt: input.lastSyncedAt === undefined ? assessedAt : input.lastSyncedAt,
            errorMessage: input.errorMessage ?? null,
          },
          include: { assessmentResult: true },
        });
      });
    },

    async markFailed(attemptId, input) {
      const prisma = resolvePrisma();
      const assessedAt = input.assessedAt ?? new Date();

      return prisma.$transaction(async (tx) => {
        const existing = await tx.practiceAttempt.findUnique({
          where: { id: attemptId },
          select: { id: true, studentId: true },
        });
        if (!existing) {
          throw new Error(`Practice attempt "${attemptId}" not found.`);
        }

        const feedbackCode = input.feedbackCode ?? 'ASSESSMENT_UNAVAILABLE';
        const rawSummaryJson = toJsonInput(input.rawSummary);

        if (input.aiProvider) {
          await tx.assessmentResult.upsert({
            where: { attemptId },
            update: {
              studentId: existing.studentId,
              provider: input.aiProvider,
              providerVersion: input.providerVersion ?? null,
              overallAccuracy: null,
              fluencyScore: null,
              completenessScore: null,
              pronunciationScore: null,
              assessmentStatus: 'Failed',
              feedbackCode,
              rawSummary: rawSummaryJson,
              assessedAt,
            },
            create: {
              attemptId,
              studentId: existing.studentId,
              provider: input.aiProvider,
              providerVersion: input.providerVersion ?? null,
              overallAccuracy: null,
              fluencyScore: null,
              completenessScore: null,
              pronunciationScore: null,
              assessmentStatus: 'Failed',
              feedbackCode,
              rawSummary: rawSummaryJson,
              assessedAt,
            },
          });
        }

        return tx.practiceAttempt.update({
          where: { id: attemptId },
          data: {
            attemptStatus: input.attemptStatus ?? 'Submitted',
            assessmentStatus: 'Failed',
            syncStatus: input.syncStatus ?? 'SYNCED',
            accuracyScore: null,
            fluencyScore: null,
            completenessScore: null,
            pronunciationScore: null,
            clarityLabel: input.clarityLabel ?? 'Could Not Check Yet',
            feedbackMessage:
              input.feedbackMessage ??
              'We saved your recording, but we could not check it right now. Please try again soon.',
            encouragementTip: input.encouragementTip ?? 'Your voice recording is safe—feel free to try again.',
            feedbackCode,
            starsEarned: 0,
            aiProvider: input.aiProvider ?? null,
            providerVersion: input.providerVersion ?? null,
            assessedAt,
            errorMessage: input.errorMessage,
          },
          include: { assessmentResult: true },
        });
      });
    },

    async findAttemptByIdForStudent(attemptId, studentId) {
      const prisma = resolvePrisma();
      return prisma.practiceAttempt.findFirst({
        where: { id: attemptId, studentId },
        include: { assessmentResult: true },
      });
    },

    async listStudentAttempts(studentId, options) {
      const prisma = resolvePrisma();
      const rawLimit = options?.limit ?? 50;
      const rawOffset = options?.offset ?? 0;
      const take = Math.max(1, Math.min(200, Math.trunc(rawLimit)));
      const skip = Math.max(0, Math.trunc(rawOffset));

      return prisma.practiceAttempt.findMany({
        where: {
          studentId,
          ...(options?.activityId ? { activityId: options.activityId } : {}),
          ...(options?.assessmentStatus ? { assessmentStatus: options.assessmentStatus } : {}),
        },
        include: { assessmentResult: true },
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      });
    },
  };
}

export const assessmentRepository = createAssessmentRepository();

export const findByClientAttemptId = (
  clientAttemptId: string,
  studentId?: string,
): Promise<PracticeAttemptWithResult | null> =>
  assessmentRepository.findByClientAttemptId(clientAttemptId, studentId);

export const createPendingAttempt = (
  input: CreatePendingAttemptInput,
): Promise<PracticeAttemptWithResult> => assessmentRepository.createPendingAttempt(input);

export const markAssessed = (
  attemptId: string,
  input: MarkAssessedInput,
): Promise<PracticeAttemptWithResult> => assessmentRepository.markAssessed(attemptId, input);

export const markInconclusive = (
  attemptId: string,
  input: MarkInconclusiveInput,
): Promise<PracticeAttemptWithResult> => assessmentRepository.markInconclusive(attemptId, input);

export const markFailed = (
  attemptId: string,
  input: MarkFailedInput,
): Promise<PracticeAttemptWithResult> => assessmentRepository.markFailed(attemptId, input);

export const findAttemptByIdForStudent = (
  attemptId: string,
  studentId: string,
): Promise<PracticeAttemptWithResult | null> =>
  assessmentRepository.findAttemptByIdForStudent(attemptId, studentId);

export const listStudentAttempts = (
  studentId: string,
  options?: ListStudentAttemptsOptions,
): Promise<PracticeAttemptWithResult[]> =>
  assessmentRepository.listStudentAttempts(studentId, options);
