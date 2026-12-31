import { toLearningLevel } from '../shared/studentLearning.ts';
import crypto from 'node:crypto';
import type pg from 'pg';
import type {
  PrismaClient,
  Student as PrismaStudent,
} from '../generated/prisma/client.ts';
import { getPgPool, getPrisma } from '../lib/prisma.ts';
import { canStudentPractise } from '../shared/classTeachers.ts';
import { createPrismaRewardRepository } from '../rewards/repository.ts';
import { buildSummary, type RewardSummary } from '../rewards/service.ts';
import type {
  AudioSpeedPref,
  AvatarKey,
  StudentProfile,
  TextSizePref,
  UserRole,
} from '../types.ts';
import {
  assessmentRepository,
  toAssessmentAttemptResponseDto,
  type AssessmentRepository,
  type PracticeAttemptWithResult,
} from './assessment.repository.ts';
import type {
  AssessmentAttemptResponseDto,
  AssessmentStatus,
  AudioValidationErrorCode,
  ListStudentAttemptsOptions,
  PhonemeScoreDto,
  StoredRecordingResult,
  StudentFeedbackDto,
  ValidatedAudioBuffer,
  WordScoreDto,
} from './assessment.types.ts';
import {
  AudioValidationError,
  storeRecording,
  validateAudioBuffer,
} from './recording.service.ts';
import {
  createSpeechProviderAdapter,
  type AssessmentProvider,
} from './speech_provider.adapter.ts';

const VALID_AVATARS: AvatarKey[] = ['amina', 'daniel', 'mei', 'farhan'];
const VALID_TEXT_SIZES: TextSizePref[] = ['Standard', 'Large (Recommended)', 'Extra Large'];
const VALID_AUDIO_SPEEDS: AudioSpeedPref[] = [
  'Slow & Clear (0.85x)',
  'Normal Pace (1.0x)',
  'Gentle Pitch + Slow',
];

export function mapPrismaStudentToProfile(student: PrismaStudent): StudentProfile {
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

  return {
    id: student.id,
    studentId: student.studentId,
    name: student.name,
    classId: student.classId,
    avatar,
    pinSet: student.pinSet,
    guardianContact: student.guardianContact,
    teacherNotes: student.teacherNotes,
    learningLevel: toLearningLevel(student.learningLevel),
    individualGoals: student.individualGoals,
    stars: student.stars,
    badges: student.badges,
    dailyGoalWords: student.dailyGoalWords,
    wordsCompletedToday: student.wordsCompletedToday,
    lastAccessedAt: student.lastAccessedAt.toISOString(),
    preferences: {
      textSize,
      audioSpeed,
      soundEnabled: student.prefSoundEnabled,
      highContrast: student.prefHighContrast,
      reducedMotion: student.prefReducedMotion,
    },
  };
}

export interface AssessmentSummaryDto {
  status: AssessmentStatus;
  overallAccuracy: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  pronunciationScore: number | null;
  recognizedText: string;
  wordScores: WordScoreDto[];
  phonemeScores: PhonemeScoreDto[];
  provider: string | null;
  providerVersion: string | null;
  assessedAt: string | null;
}

export type AssessmentRewardsPayload =
  | (RewardSummary & { totalStars?: number })
  | (Record<string, unknown> & { totalStars?: number });

export interface SubmitAudioAttemptResult {
  attempt: AssessmentAttemptResponseDto;
  assessment: AssessmentSummaryDto;
  feedback: StudentFeedbackDto;
  student: StudentProfile;
  rewards: AssessmentRewardsPayload | null;
  idempotentReplay: boolean;
}

export interface SubmitAudioAttemptInput {
  studentId: string;
  activityId: string;
  audioBuffer: Buffer | null | undefined;
  mimeType: string | null | undefined;
  clientAttemptId?: string | null;
  recordedAt?: string | Date | null;
  durationMs?: number | null;
  locale?: string | null;
  targetText?: string | null;
  targetPhoneme?: string | null;
}

export class AssessmentServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly childMessage: string;
  readonly recoverable: boolean;
  readonly attempt?: AssessmentAttemptResponseDto;
  readonly feedback?: StudentFeedbackDto;

  constructor(params: {
    statusCode: number;
    code: string;
    message: string;
    childMessage?: string;
    recoverable?: boolean;
    attempt?: AssessmentAttemptResponseDto;
    feedback?: StudentFeedbackDto;
  }) {
    super(params.message);
    this.name = 'AssessmentServiceError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.childMessage = params.childMessage ?? params.message;
    this.recoverable = params.recoverable ?? false;
    this.attempt = params.attempt;
    this.feedback = params.feedback;
  }
}

function getChildFriendlyAudioValidationMessage(code: AudioValidationErrorCode): string {
  switch (code) {
    case 'AUDIO_MISSING':
      return "We didn't catch a recording yet. Tap the microphone button and say the word!";
    case 'AUDIO_TOO_SMALL':
      return 'That recording was super tiny! Tap the microphone and speak clearly.';
    case 'AUDIO_TOO_LARGE':
      return "That recording is a little too long. Let's keep our recording short and sweet!";
    case 'UNSUPPORTED_AUDIO_FORMAT':
      return "Oops! We couldn't read that sound file. Please tap Record Again using the microphone.";
    case 'INVALID_WAV_HEADER':
      return "Something went wrong saving that sound. Let's tap Record Again and try once more!";
    case 'AUDIO_TOO_SHORT':
      return 'That was super quick! Hold the recording a moment longer while you say the word.';
    case 'AUDIO_TOO_LONG':
      return 'That recording was a bit too long. Try saying just the practice word clearly!';
    case 'AUDIO_NEAR_SILENT':
      return "We couldn't hear that clearly — let's try one more time!";
    default:
      return "Let's try recording your voice one more time!";
  }
}

export interface TeacherDetailDto {
  attemptId: string;
  studentId: string;
  activityId: string;
  targetText: string;
  recognizedText: string;
  attemptStatus: AssessmentAttemptResponseDto['attemptStatus'];
  assessmentStatus: AssessmentAttemptResponseDto['assessmentStatus'];
  overallAccuracy: number | null;
  pronunciationScore: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  wordScores: WordScoreDto[];
  phonemeScores: PhonemeScoreDto[];
  aiProvider: string | null;
  providerVersion: string | null;
  audioUrl: string | null;
  durationMs: number | null;
  recordedAt: string;
  assessedAt: string | null;
}

export function toTeacherDetail(
  attempt: AssessmentAttemptResponseDto,
): TeacherDetailDto {
  return {
    attemptId: attempt.attemptId,
    studentId: attempt.studentId,
    activityId: attempt.activityId,
    targetText: attempt.targetText,
    recognizedText: attempt.spokenText,
    attemptStatus: attempt.attemptStatus,
    assessmentStatus: attempt.assessmentStatus,
    overallAccuracy: attempt.accuracyScore,
    pronunciationScore: attempt.pronunciationScore,
    fluencyScore: attempt.fluencyScore,
    completenessScore: attempt.completenessScore,
    wordScores: attempt.wordScores,
    phonemeScores: attempt.phonemeScores,
    aiProvider: attempt.aiProvider,
    providerVersion: attempt.providerVersion,
    audioUrl: attempt.audioUrl,
    durationMs: attempt.durationMs,
    recordedAt: attempt.recordedAt,
    assessedAt: attempt.assessedAt,
  };
}

export async function handleFailedAssessment(params: {
  repo: AssessmentRepository;
  attemptId: string;
  student: StudentProfile;
  error: unknown;
}): Promise<AssessmentServiceError> {
  const errorMessage =
    params.error instanceof Error
      ? params.error.message
      : 'Speech assessment service unavailable.';
  const failedFeedback: StudentFeedbackDto = {
    clarityLabel: 'Could Not Check Right Now',
    feedbackMessage:
      'We saved your voice recording safely, but our listening helper could not check it right now. Let’s try again in a moment!',
    encouragementTip:
      'Your recording is safe — tap Try Again whenever you are ready!',
    feedbackCode: 'ASSESSMENT_UNAVAILABLE',
    starsEarned: 0,
    canRetry: true,
  };

  const failedRecord = await params.repo.markFailed(params.attemptId, {
    attemptStatus: 'Failed',
    syncStatus: 'SYNCED',
    clarityLabel: failedFeedback.clarityLabel,
    feedbackMessage: failedFeedback.feedbackMessage,
    encouragementTip: failedFeedback.encouragementTip,
    feedbackCode: failedFeedback.feedbackCode,
    errorMessage,
  });

  const failedDto = toAssessmentAttemptResponseDto(failedRecord, {
    idempotentReplay: false,
    student: params.student,
  });

  return new AssessmentServiceError({
    statusCode: 502,
    code: 'SPEECH_PROVIDER_UNAVAILABLE',
    message: errorMessage,
    childMessage: failedFeedback.feedbackMessage,
    recoverable: true,
    attempt: failedDto,
    feedback: failedFeedback,
  });
}

export function toStudentFeedback(params: {
  status: 'Assessed' | 'Inconclusive';
  accuracyScore: number | null;
  targetText: string;
  articulationTip?: string | null;
  wordScores?: WordScoreDto[];
  phonemeScores?: PhonemeScoreDto[];
  feedbackCode?: string | null;
}): StudentFeedbackDto {
  const cleanTarget = params.targetText.trim() || 'your word';
  const cleanTip = params.articulationTip?.trim() || '';
  const phonemeScores = params.phonemeScores ?? [];
  const wordScores = params.wordScores ?? [];

  const scoredPhonemes = phonemeScores
    .filter(
      (p): p is PhonemeScoreDto & { accuracyScore: number } =>
        typeof p.accuracyScore === 'number' && Number.isFinite(p.accuracyScore),
    )
    .slice()
    .sort((a, b) => a.accuracyScore - b.accuracyScore);

  const scoredWords = wordScores
    .filter(
      (w): w is WordScoreDto & { accuracyScore: number } =>
        typeof w.accuracyScore === 'number' && Number.isFinite(w.accuracyScore),
    )
    .slice()
    .sort((a, b) => a.accuracyScore - b.accuracyScore);

  const focusPhonemes = Array.from(
    new Set(
      scoredPhonemes
        .filter((p) => p.accuracyScore < 75)
        .map((p) => p.phoneme)
        .filter(Boolean),
    ),
  ).slice(0, 3);

  const lowestPhoneme = scoredPhonemes[0];
  const lowestWord = scoredWords[0];

  if (
    params.status === 'Inconclusive' ||
    params.accuracyScore === null ||
    !Number.isFinite(params.accuracyScore)
  ) {
    return {
      clarityLabel: "Let's Try One More Time!",
      feedbackMessage: "We couldn't hear that clearly — let's try one more time!",
      encouragementTip:
        cleanTip ||
        'Hold the microphone a little closer and speak in a calm, clear voice.',
      feedbackCode: params.feedbackCode ?? 'NO_SPEECH_DETECTED',
      starsEarned: 0,
      canRetry: true,
    };
  }

  const score = params.accuracyScore;

  if (score >= 85) {
    return {
      clarityLabel: 'Super Clear Voice!',
      feedbackMessage: `Awesome job! You said "${cleanTarget}" with a super clear voice! Ready to try another word or listen back?`,
      encouragementTip:
        cleanTip || 'Keep using that calm, confident voice on your next practice step!',
      feedbackCode: 'EXCELLENT_CLARITY',
      starsEarned: 3,
      canRetry: true,
      ...(focusPhonemes.length > 0 ? { focusPhonemes } : {}),
    };
  }

  if (score >= 60) {
    let tip: string;
    if (lowestPhoneme && cleanTip) {
      tip = `Give a little extra care to the "${lowestPhoneme.phoneme}" sound. ${cleanTip}`;
    } else if (lowestPhoneme) {
      const wordHint = lowestWord ? ` in "${lowestWord.word}"` : '';
      tip = `Try taking your time on the "${lowestPhoneme.phoneme}" sound${wordHint}.`;
    } else if (cleanTip) {
      tip = cleanTip;
    } else if (lowestWord) {
      tip = `Try saying "${lowestWord.word}" slowly and clearly one more time.`;
    } else {
      tip = 'Listen to the example once more, then speak slowly and clearly.';
    }

    return {
      clarityLabel: 'Great Effort — Almost There!',
      feedbackMessage: `Great effort saying "${cleanTarget}"! You are so close — let's try once more!`,
      encouragementTip: tip,
      feedbackCode: 'GOOD_EFFORT_ALMOST_THERE',
      starsEarned: 2,
      canRetry: true,
      ...(focusPhonemes.length > 0 ? { focusPhonemes } : {}),
    };
  }

  let gentleTip: string;
  if (cleanTip) {
    gentleTip = `${cleanTip} Take a gentle breath and go at your own pace.`;
  } else if (lowestPhoneme) {
    gentleTip = `Listen to "${cleanTarget}" first, then take your time with the "${lowestPhoneme.phoneme}" sound.`;
  } else {
    gentleTip = `Listen to "${cleanTarget}" first, then try speaking slowly and gently.`;
  }

  return {
    clarityLabel: 'Nice Try — Keep Going!',
    feedbackMessage: `Nice try practising "${cleanTarget}"! Every time you speak, your voice grows stronger.`,
    encouragementTip: gentleTip,
    feedbackCode: 'KEEP_PRACTISING',
    starsEarned: 1,
    canRetry: true,
    ...(focusPhonemes.length > 0 ? { focusPhonemes } : {}),
  };
}

function toAssessmentSummary(attemptDto: AssessmentAttemptResponseDto): AssessmentSummaryDto {
  return {
    status: attemptDto.assessmentStatus,
    overallAccuracy: attemptDto.accuracyScore,
    fluencyScore: attemptDto.fluencyScore,
    completenessScore: attemptDto.completenessScore,
    pronunciationScore: attemptDto.pronunciationScore,
    recognizedText: attemptDto.spokenText,
    wordScores: attemptDto.wordScores,
    phonemeScores: attemptDto.phonemeScores,
    provider: attemptDto.aiProvider,
    providerVersion: attemptDto.providerVersion,
    assessedAt: attemptDto.assessedAt,
  };
}

export interface ActivityLookupRecord {
  id: string;
  word: string;
  phonetic: string;
  articulationTip: string;
}

export interface AssessmentDomainStore {
  findStudentById(studentId: string): Promise<StudentProfile | null>;
  findActivityById(activityId: string): Promise<ActivityLookupRecord | null>;
  /** False when the activity exists but was not made by a teacher of the student's class for it. */
  isActivityForStudent(activityId: string, studentId: string, classId: string): Promise<boolean>;
  awardStarsAndCompleteWord(studentId: string, starsEarned: number): Promise<StudentProfile>;
  findAttemptById(attemptId: string): Promise<PracticeAttemptWithResult | null>;
  isTeacherAssignedToStudent(teacherId: string, studentId: string): Promise<boolean>;
}

export function createPrismaAssessmentDomainStore(
  getPrismaFn: () => PrismaClient = getPrisma,
): AssessmentDomainStore {
  return {
    async findStudentById(studentId) {
      const prisma = getPrismaFn();
      const student = await prisma.student.findUnique({ where: { id: studentId } });
      return student ? mapPrismaStudentToProfile(student) : null;
    },

    async findActivityById(activityId) {
      const prisma = getPrismaFn();

      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activityId)) {
        const lesson = await prisma.lessonActivity.findUnique({
          where: { id: activityId },
          include: {
            targets: {
              orderBy: { orderIndex: 'asc' },
              take: 1,
            },
          },
        });
        if (lesson) {
          const firstTarget = lesson.targets[0];
          return {
            id: lesson.id,
            word: firstTarget?.targetText || lesson.title,
            phonetic: firstTarget ? firstTarget.phonemes.join(' ') : '',
            articulationTip: firstTarget?.articulationGuidance || lesson.description,
          };
        }

        const target = await prisma.pronunciationTarget.findUnique({
          where: { id: activityId },
        });
        if (target) {
          return {
            id: target.lessonActivityId,
            word: target.targetText,
            phonetic: target.phonemes.join(' '),
            articulationTip: target.articulationGuidance,
          };
        }
      }

      return null;
    },

    async isActivityForStudent(activityId, studentId, classId) {
      const prisma = getPrismaFn();
      // Publication is not checked: recordings queued offline may sync after an unpublish.
      const lesson = await prisma.lessonActivity.findUnique({
        where: { id: activityId },
        select: { id: true, createdBy: true, classIds: true },
      });
      return lesson !== null && canStudentPractise(prisma, lesson, studentId, classId);
    },

    async awardStarsAndCompleteWord(studentId, starsEarned) {
      const prisma = getPrismaFn();
      const stu = await prisma.student.findUnique({ where: { id: studentId } });
      if (!stu) {
        throw new AssessmentServiceError({
          statusCode: 404,
          code: 'STUDENT_NOT_FOUND',
          message: 'Student profile not found.',
        });
      }

      const nextStars = stu.stars + Math.max(0, starsEarned);
      const nextBadges = [...stu.badges];
      if (nextStars >= 5 && !nextBadges.includes('First Word')) nextBadges.push('First Word');
      if (nextStars >= 10 && !nextBadges.includes('Brave Speaker')) {
        nextBadges.push('Brave Speaker');
      }
      if (nextStars >= 15 && !nextBadges.includes('Star Listener')) {
        nextBadges.push('Star Listener');
      }
      if (nextStars >= 25 && !nextBadges.includes('Voice Champion')) {
        nextBadges.push('Voice Champion');
      }

      const updated = await prisma.student.update({
        where: { id: stu.id },
        data: {
          stars: nextStars,
          badges: nextBadges,
          wordsCompletedToday:
            stu.dailyGoalWords > 0
              ? Math.min(stu.dailyGoalWords, stu.wordsCompletedToday + 1)
              : stu.wordsCompletedToday + 1,
          lastAccessedAt: new Date(),
        },
      });

      return mapPrismaStudentToProfile(updated);
    },

    async findAttemptById(attemptId) {
      const prisma = getPrismaFn();
      return prisma.practiceAttempt.findUnique({
        where: { id: attemptId },
        include: { assessmentResult: true },
      });
    },

    async isTeacherAssignedToStudent(teacherId, studentId) {
      const prisma = getPrismaFn();
      const [student, teacher, teacherClasses] = await Promise.all([
        prisma.student.findUnique({ where: { id: studentId } }),
        prisma.staffUser.findUnique({ where: { id: teacherId } }),
        prisma.classroom.findMany({ where: { teacherId } }),
      ]);
      if (!student || !teacher) return false;
      const allowedClassIds = new Set<string>([
        ...(teacher.assignedClassIds || []),
        ...teacherClasses.map((cls) => cls.id),
      ]);
      return Boolean(student.classId) && allowedClassIds.has(student.classId);
    },
  };
}

export interface AssessmentServiceDeps {
  repo?: AssessmentRepository;
  provider?: AssessmentProvider;
  store?: AssessmentDomainStore;
  storeRecordingFn?: (params: {
    studentId: string;
    attemptId: string;
    buffer: Buffer;
    mimeType: string;
    rejectNearSilence?: boolean;
  }) => Promise<StoredRecordingResult>;
  validateAudioFn?: (
    buffer: Buffer | null | undefined,
    mimeType: string | null | undefined,
    options?: { rejectNearSilence?: boolean },
  ) => ValidatedAudioBuffer;
  getPrismaFn?: () => PrismaClient;
  getPoolFn?: () => pg.Pool;
  evaluateRewardsFn?: (studentId: string) => Promise<AssessmentRewardsPayload | null>;
}

export interface AuthorizedCaller {
  userId: string;
  role: UserRole;
}

export interface AssessmentService {
  submitAttempt(input: SubmitAudioAttemptInput): Promise<SubmitAudioAttemptResult>;
  listStudentHistory(
    studentId: string,
    options?: ListStudentAttemptsOptions,
  ): Promise<AssessmentAttemptResponseDto[]>;
  getAuthorizedAttempt(
    attemptId: string,
    caller: AuthorizedCaller,
  ): Promise<{
    record: PracticeAttemptWithResult;
    dto: AssessmentAttemptResponseDto;
  }>;
}

function parseRecordedAt(raw: string | Date | null | undefined): Date {
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw.trim());
    if (Number.isFinite(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

function parseOptionalDurationMs(raw: number | null | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  return null;
}

export function createAssessmentService(deps?: AssessmentServiceDeps): AssessmentService {
  const getPrismaFn = deps?.getPrismaFn ?? getPrisma;
  const getPoolFn = deps?.getPoolFn ?? getPgPool;
  const repo = deps?.repo ?? assessmentRepository;
  const provider = deps?.provider ?? createSpeechProviderAdapter();
  const domainStore = deps?.store ?? createPrismaAssessmentDomainStore(getPrismaFn);
  const storeRecordingFn = deps?.storeRecordingFn ?? storeRecording;
  const validateAudioFn = deps?.validateAudioFn ?? validateAudioBuffer;

  const evaluateRewardsFn: (studentId: string) => Promise<AssessmentRewardsPayload | null> =
    deps?.evaluateRewardsFn ??
    (async (studentUuid: string) => {
      try {
        const rewardRepo = createPrismaRewardRepository(getPrismaFn);
        return await buildSummary(rewardRepo, studentUuid);
      } catch (err) {
        console.error('Rewards sync warning during assessment:', err);
        return null;
      }
    });

  return {
    async submitAttempt(input) {
      const student = await domainStore.findStudentById(input.studentId);
      if (!student) {
        throw new AssessmentServiceError({
          statusCode: 404,
          code: 'STUDENT_NOT_FOUND',
          message: 'Student profile not found.',
          childMessage: 'We could not find your student profile. Please sign in again.',
        });
      }

      const activityId = (input.activityId || '').trim();
      if (!activityId) {
        throw new AssessmentServiceError({
          statusCode: 400,
          code: 'ACTIVITY_REQUIRED',
          message: 'activityId is required.',
          childMessage: 'Please pick a practice word before recording.',
        });
      }

      const activity = await domainStore.findActivityById(activityId);
      const fallbackTargetText = input.targetText?.trim() || '';
      if (!activity && !fallbackTargetText) {
        throw new AssessmentServiceError({
          statusCode: 404,
          code: 'ACTIVITY_NOT_FOUND',
          message: 'Learning activity not found.',
          childMessage: 'We could not find that practice word. Please go back and pick another!',
        });
      }

      if (
        activity &&
        !(await domainStore.isActivityForStudent(activity.id, student.id, student.classId))
      ) {
        throw new AssessmentServiceError({
          statusCode: 403,
          code: 'ACTIVITY_NOT_ASSIGNED',
          message: "This activity was not created by the student's teacher.",
          childMessage: 'This word is not on your list. Please go back and pick another!',
        });
      }

      const targetText = fallbackTargetText || activity!.word;
      const targetPhoneme = input.targetPhoneme?.trim() || activity?.phonetic || undefined;
      const articulationTip = activity?.articulationTip || null;
      const locale = input.locale?.trim() || 'en-US';
      const trimmedClientId = input.clientAttemptId?.trim() || null;

      // Step b: Check idempotency via clientAttemptId
      let existingRecord: PracticeAttemptWithResult | null = null;
      if (trimmedClientId) {
        try {
          existingRecord = await repo.findByClientAttemptId(trimmedClientId, input.studentId);
        } catch (err) {
          throw new AssessmentServiceError({
            statusCode: 409,
            code: 'CLIENT_ATTEMPT_CONFLICT',
            message:
              err instanceof Error ? err.message : 'clientAttemptId belongs to another student.',
            childMessage: "Let's start a fresh recording for this word!",
          });
        }

        if (
          existingRecord &&
          (existingRecord.assessmentStatus === 'Assessed' ||
            existingRecord.assessmentStatus === 'Inconclusive')
        ) {
          const replayAttemptDto = toAssessmentAttemptResponseDto(existingRecord, {
            idempotentReplay: true,
            student,
          });
          replayAttemptDto.feedback.canRetry = true;
          return {
            attempt: replayAttemptDto,
            assessment: toAssessmentSummary(replayAttemptDto),
            feedback: replayAttemptDto.feedback,
            student,
            rewards: null,
            idempotentReplay: true,
          };
        }
      }

      // Step c: Validate audio buffer
      let validated: ValidatedAudioBuffer;
      try {
        validated = validateAudioFn(input.audioBuffer, input.mimeType);
      } catch (err) {
        if (err instanceof AudioValidationError) {
          throw new AssessmentServiceError({
            statusCode: err.statusCode || 400,
            code: err.code,
            message: err.message,
            childMessage: getChildFriendlyAudioValidationMessage(err.code),
          });
        }
        throw err;
      }

      // Step d: Store recording & create pending attempt
      const attemptId = existingRecord?.id ?? `att-${crypto.randomUUID()}`;
      const audioBuffer = input.audioBuffer!;
      const stored = await storeRecordingFn({
        studentId: input.studentId,
        attemptId,
        buffer: audioBuffer,
        mimeType: validated.normalizedMimeType,
      });

      const recordedAt = parseRecordedAt(input.recordedAt);
      const clientDurationMs = parseOptionalDurationMs(input.durationMs);
      const durationMs = stored.durationMs ?? clientDurationMs ?? null;

      if (!existingRecord) {
        await repo.createPendingAttempt({
          id: attemptId,
          clientAttemptId: trimmedClientId,
          studentId: input.studentId,
          activityId,
          word: activity?.word ?? targetText,
          targetText,
          targetPhonemes: targetPhoneme ?? null,
          locale,
          audioUrl: stored.audioUrl,
          recordingRef: stored.recordingRef,
          audioMimeType: stored.normalizedMimeType,
          durationMs,
          attemptStatus: 'Submitted',
          syncStatus: 'SYNCED',
          recordedAt,
        });
      }

      // Step e: Near-silent gate -> Inconclusive without wasting external API call
      if (stored.isNearSilent) {
        const silentFeedback = toStudentFeedback({
          status: 'Inconclusive',
          accuracyScore: null,
          targetText,
          articulationTip,
          feedbackCode: 'NO_SPEECH_DETECTED',
        });

        const inconclusiveRecord = await repo.markInconclusive(attemptId, {
          spokenText: '',
          clarityLabel: silentFeedback.clarityLabel,
          feedbackMessage: silentFeedback.feedbackMessage,
          encouragementTip: silentFeedback.encouragementTip,
          feedbackCode: silentFeedback.feedbackCode,
          starsEarned: 0,
          aiProvider: 'audio-gate',
          providerVersion: 'rms-v1',
          wordScores: [],
          phonemeScores: [],
          rawSummary: {
            reason: 'near_silent_audio',
            rmsAmplitude: stored.rmsAmplitude,
            durationMs,
          },
        });

        const attemptDto = toAssessmentAttemptResponseDto(inconclusiveRecord, {
          idempotentReplay: false,
          student,
        });
        attemptDto.feedback.canRetry = true;

        return {
          attempt: attemptDto,
          assessment: toAssessmentSummary(attemptDto),
          feedback: attemptDto.feedback,
          student,
          rewards: null,
          idempotentReplay: false,
        };
      }

      // Step e/f/g: Invoke speech provider & persist outcome
      let providerResult;
      try {
        providerResult = await provider.assess({
          audioBuffer,
          mimeType: stored.normalizedMimeType,
          targetText,
          targetPhoneme,
          locale,
        });
      } catch (err) {
        throw await handleFailedAssessment({
          repo,
          attemptId,
          student,
          error: err,
        });
      }

      if (
        providerResult.status === 'Inconclusive' ||
        providerResult.overallAccuracy === null ||
        !Number.isFinite(providerResult.overallAccuracy)
      ) {
        const inconclusiveFeedback = toStudentFeedback({
          status: 'Inconclusive',
          accuracyScore: null,
          targetText,
          articulationTip,
          wordScores: providerResult.wordScores,
          phonemeScores: providerResult.phonemeScores,
          feedbackCode: providerResult.feedbackCode ?? 'NO_SPEECH_DETECTED',
        });

        const inconclusiveRecord = await repo.markInconclusive(attemptId, {
          spokenText: providerResult.recognizedText,
          clarityLabel: inconclusiveFeedback.clarityLabel,
          feedbackMessage: inconclusiveFeedback.feedbackMessage,
          encouragementTip: inconclusiveFeedback.encouragementTip,
          feedbackCode: inconclusiveFeedback.feedbackCode,
          starsEarned: 0,
          aiProvider: providerResult.provider,
          providerVersion: providerResult.providerVersion,
          wordScores: providerResult.wordScores,
          phonemeScores: providerResult.phonemeScores,
          rawSummary: providerResult.rawSummary,
        });

        const attemptDto = toAssessmentAttemptResponseDto(inconclusiveRecord, {
          idempotentReplay: false,
          student,
        });
        attemptDto.feedback.canRetry = true;

        return {
          attempt: attemptDto,
          assessment: toAssessmentSummary(attemptDto),
          feedback: attemptDto.feedback,
          student,
          rewards: null,
          idempotentReplay: false,
        };
      }

      // Assessed outcome -> persist scores, award stars, and sync student rewards
      const assessedFeedback = toStudentFeedback({
        status: 'Assessed',
        accuracyScore: providerResult.overallAccuracy,
        targetText,
        articulationTip,
        wordScores: providerResult.wordScores,
        phonemeScores: providerResult.phonemeScores,
        feedbackCode: providerResult.feedbackCode,
      });

      const assessedRecord = await repo.markAssessed(attemptId, {
        spokenText: providerResult.recognizedText || targetText,
        accuracyScore: providerResult.overallAccuracy,
        fluencyScore: providerResult.fluencyScore,
        completenessScore: providerResult.completenessScore,
        pronunciationScore: providerResult.pronunciationScore,
        wordScores: providerResult.wordScores,
        phonemeScores: providerResult.phonemeScores,
        clarityLabel: assessedFeedback.clarityLabel,
        feedbackMessage: assessedFeedback.feedbackMessage,
        encouragementTip: assessedFeedback.encouragementTip,
        feedbackCode: assessedFeedback.feedbackCode,
        starsEarned: assessedFeedback.starsEarned,
        aiProvider: providerResult.provider,
        providerVersion: providerResult.providerVersion,
        rawSummary: providerResult.rawSummary,
      });

      let updatedStudent = await domainStore.awardStarsAndCompleteWord(
        input.studentId,
        assessedFeedback.starsEarned,
      );

      // Record activity completion so Teacher/Admin Student Progress stays in sync with Student Dashboard
      if (assessedFeedback.starsEarned >= 1) {
        try {
          const prisma = getPrismaFn();
          const progLogId = `prog-${input.studentId}-${activity.id}`;
          const payload = JSON.stringify({
            studentId: input.studentId,
            activityId: activity.id,
            status: 'Completed',
            progressPct: 100,
          });
          await prisma.activityLog?.upsert?.({
            where: { id: progLogId },
            update: {
              action: `[DEMO_PROGRESS:${payload}]`,
              timestamp: new Date().toISOString(),
            },
            create: {
              id: progLogId,
              account: updatedStudent.name,
              action: `[DEMO_PROGRESS:${payload}]`,
              timestamp: new Date().toISOString(),
            },
          });
        } catch {
          // Ignore if activityLog is unavailable in unit-test mocks
        }
      }

      const rewards = await evaluateRewardsFn(input.studentId);
      const refreshedStudent = await domainStore.findStudentById(input.studentId);
      if (refreshedStudent) {
        updatedStudent = refreshedStudent;
      }

      const attemptDto = toAssessmentAttemptResponseDto(assessedRecord, {
        idempotentReplay: false,
        student: updatedStudent,
        focusPhonemes: assessedFeedback.focusPhonemes,
      });
      attemptDto.feedback.canRetry = true;

      return {
        attempt: attemptDto,
        assessment: toAssessmentSummary(attemptDto),
        feedback: attemptDto.feedback,
        student: updatedStudent,
        rewards,
        idempotentReplay: false,
      };
    },

    async listStudentHistory(studentId, options) {
      const rows = await repo.listStudentAttempts(studentId, options);
      return rows.map((row) => toAssessmentAttemptResponseDto(row));
    },

    async getAuthorizedAttempt(attemptId, caller) {
      const trimmedId = attemptId.trim();
      if (!trimmedId) {
        throw new AssessmentServiceError({
          statusCode: 400,
          code: 'ATTEMPT_ID_REQUIRED',
          message: 'Attempt ID is required.',
        });
      }

      const record = await domainStore.findAttemptById(trimmedId);
      if (!record) {
        throw new AssessmentServiceError({
          statusCode: 404,
          code: 'ATTEMPT_NOT_FOUND',
          message: 'Assessment attempt not found.',
        });
      }

      if (caller.role === 'Student') {
        if (record.studentId !== caller.userId) {
          throw new AssessmentServiceError({
            statusCode: 403,
            code: 'FORBIDDEN_ATTEMPT_ACCESS',
            message: 'Students can only access their own assessment attempts.',
          });
        }
      } else if (caller.role === 'Teacher') {
        const assigned = await domainStore.isTeacherAssignedToStudent(
          caller.userId,
          record.studentId,
        );
        if (!assigned) {
          throw new AssessmentServiceError({
            statusCode: 403,
            code: 'FORBIDDEN_CLASS_ACCESS',
            message:
              'Access denied. Teachers can only view assessment attempts for students in their assigned classes.',
          });
        }
      } else if (caller.role !== 'Administrator') {
        throw new AssessmentServiceError({
          statusCode: 403,
          code: 'FORBIDDEN_ROLE',
          message: 'You do not have permission to access this assessment attempt.',
        });
      }

      return {
        record,
        dto: toAssessmentAttemptResponseDto(record),
      };
    },
  };
}
