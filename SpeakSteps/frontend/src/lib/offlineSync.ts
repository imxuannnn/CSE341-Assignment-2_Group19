import { ApiHttpError } from './api.ts';
import {
  submitAudioAttempt,
  type SubmitAudioAttemptResponse,
} from './assessmentApi.ts';
import {
  countPendingAttempts,
  getPendingAudioAttempts,
  removePendingAttempt,
  savePendingAudioAttempt,
  updatePendingAttemptStatus,
  type PendingAudioAttempt,
} from './offlineDb.ts';
import type { RewardSummary } from '../rewards/rewardsApi.ts';
import type {
  AssessmentAttemptResponseDto,
  StudentProfile,
} from '../types.ts';

export const OFFLINE_SYNC_CHANGED_EVENT = 'speaksteps:pending-sync-changed';

export interface SubmitAudioPronunciationParams {
  token: string;
  studentId: string;
  activityId: string;
  word: string;
  phonetic?: string;
  locale?: string;
  audioBlob: Blob;
  mimeType?: string;
  durationMs: number;
  recordedAt: string;
  clientAttemptId?: string;
}

export type SubmitAudioPronunciationResult =
  | {
      queuedOffline: false;
      clientAttemptId: string;
      response: SubmitAudioAttemptResponse;
    }
  | {
      queuedOffline: true;
      clientAttemptId: string;
      pendingRecord: PendingAudioAttempt;
      attempt: AssessmentAttemptResponseDto;
    };

export interface SyncPendingAudioResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  latestStudent?: StudentProfile;
  latestRewards?: RewardSummary | null;
}

function generateClientAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Returns true ONLY for genuine network / connectivity errors (never for HTTP 4xx/5xx responses).
 */
export function isNetworkConnectivityError(err: unknown): boolean {
  if (err instanceof ApiHttpError) {
    return false;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (
    err instanceof Error &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(
      err.message,
    )
  ) {
    return true;
  }
  return false;
}

function emitPendingSyncChanged(studentId: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(OFFLINE_SYNC_CHANGED_EVENT, {
        detail: { studentId },
      }),
    );
  }
}

/**
 * Convert a queued IndexedDB PendingAudioAttempt into a standard AssessmentAttemptResponseDto
 * so AssessmentFeedback and My Past Tries can render it consistently while offline.
 */
export function buildLocalPendingAttemptDto(
  record: PendingAudioAttempt,
): AssessmentAttemptResponseDto {
  return {
    attemptId: record.id,
    clientAttemptId: record.id,
    studentId: record.studentId,
    activityId: record.activityId,
    targetText: record.word,
    targetPhonemes: [],
    locale: record.locale,
    spokenText: '',
    attemptStatus: 'Pending Sync',
    assessmentStatus: 'Pending Assessment',
    syncStatus: record.syncStatus,
    audioUrl: null,
    audioMimeType: record.mimeType,
    durationMs: record.durationMs,
    accuracyScore: null,
    fluencyScore: null,
    completenessScore: null,
    pronunciationScore: null,
    wordScores: [],
    phonemeScores: [],
    feedback: {
      clarityLabel: 'Saved on This Tablet!',
      feedbackMessage:
        'Saved on this tablet! We will check it as soon as the internet is back.',
      encouragementTip:
        'You can keep practising other words while offline — your voice recording is safe.',
      feedbackCode: 'PENDING_OFFLINE_SYNC',
      starsEarned: 0,
      canRetry: true,
    },
    aiProvider: null,
    providerVersion: null,
    recordedAt: record.recordedAt,
    submittedAt: null,
    assessedAt: null,
    lastSyncedAt: null,
    errorMessage: record.lastError ?? null,
  };
}

function buildAudioAttemptFormData(params: {
  activityId: string;
  clientAttemptId: string;
  audioBlob: Blob;
  recordedAt: string;
  durationMs: number;
  locale: string;
  targetText?: string;
  targetPhoneme?: string;
}): FormData {
  const formData = new FormData();
  formData.append(
    'audio',
    params.audioBlob,
    `${params.activityId}-${params.clientAttemptId}.wav`,
  );
  formData.append('activityId', params.activityId);
  formData.append('clientAttemptId', params.clientAttemptId);
  formData.append('recordedAt', params.recordedAt);
  formData.append('durationMs', String(params.durationMs));
  formData.append('locale', params.locale);
  if (params.targetText) {
    formData.append('targetText', params.targetText);
  }
  if (params.targetPhoneme) {
    formData.append('targetPhoneme', params.targetPhoneme);
  }
  return formData;
}

/**
 * Submit a recorded audio pronunciation attempt online, or queue the binary WAV Blob
 * in IndexedDB (`Pending Sync`) when offline or when a mid-request network drop occurs.
 * HTTP 400 validation errors are NEVER queued offline and are rethrown to the caller.
 */
export async function submitAudioPronunciationAttempt(
  params: SubmitAudioPronunciationParams,
): Promise<SubmitAudioPronunciationResult> {
  const clientAttemptId =
    params.clientAttemptId?.trim() || generateClientAttemptId();
  const locale = params.locale || 'en-US';
  const mimeType = params.mimeType || params.audioBlob.type || 'audio/wav';

  const queueLocally = async (): Promise<SubmitAudioPronunciationResult> => {
    const pendingRecord = await savePendingAudioAttempt({
      id: clientAttemptId,
      studentId: params.studentId,
      activityId: params.activityId,
      word: params.word,
      phonetic: params.phonetic,
      locale,
      audioBlob: params.audioBlob,
      mimeType,
      durationMs: params.durationMs,
      recordedAt: params.recordedAt,
      syncStatus: 'PENDING',
      retryCount: 0,
    });
    emitPendingSyncChanged(params.studentId);
    return {
      queuedOffline: true,
      clientAttemptId,
      pendingRecord,
      attempt: buildLocalPendingAttemptDto(pendingRecord),
    };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return queueLocally();
  }

  try {
    const formData = buildAudioAttemptFormData({
      activityId: params.activityId,
      clientAttemptId,
      audioBlob: params.audioBlob,
      recordedAt: params.recordedAt,
      durationMs: params.durationMs,
      locale,
      targetText: params.word,
      targetPhoneme: params.phonetic,
    });

    const response = await submitAudioAttempt(params.token, formData);
    await removePendingAttempt(clientAttemptId).catch(() => {});
    emitPendingSyncChanged(params.studentId);

    return {
      queuedOffline: false,
      clientAttemptId,
      response,
    };
  } catch (err) {
    if (isNetworkConnectivityError(err)) {
      return queueLocally();
    }
    throw err;
  }
}

// Per-student in-memory lock preventing concurrent sync runs
const activeSyncLocks = new Map<string, Promise<SyncPendingAudioResult>>();

/**
 * Replay all queued offline audio recordings (and any legacy v1 text attempts)
 * sequentially with their original `clientAttemptId` for idempotent server persistence.
 */
export async function syncPendingAudioAttempts(
  token: string,
  studentId: string,
): Promise<SyncPendingAudioResult> {
  const existingRun = activeSyncLocks.get(studentId);
  if (existingRun) {
    return existingRun;
  }

  const runPromise = (async (): Promise<SyncPendingAudioResult> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const remainingCount = await countPendingAttempts(studentId);
      return { syncedCount: 0, failedCount: 0, remainingCount };
    }

    let syncedCount = 0;
    let failedCount = 0;
    let latestStudent: StudentProfile | undefined;
    let latestRewards: RewardSummary | null | undefined;

    // Sequentially replay queued binary audio recordings with original clientAttemptId
    const pendingAudio = await getPendingAudioAttempts(studentId);
    for (const item of pendingAudio) {
      try {
        const formData = buildAudioAttemptFormData({
          activityId: item.activityId,
          clientAttemptId: item.id,
          audioBlob: item.audioBlob,
          recordedAt: item.recordedAt,
          durationMs: item.durationMs,
          locale: item.locale,
          targetText: item.word,
          targetPhoneme: item.phonetic,
        });

        const res = await submitAudioAttempt(token, formData);
        await removePendingAttempt(item.id);
        syncedCount += 1;
        latestStudent = res.student;
        latestRewards = res.rewards;
      } catch (err) {
        if (isNetworkConnectivityError(err)) {
          // Network dropped mid-sync: keep remaining items PENDING for next reconnect
          await updatePendingAttemptStatus(item.id, {
            syncStatus: 'PENDING',
            lastError: 'Waiting for internet connection.',
          }).catch(() => {});
          break;
        }

        // Persistent HTTP error (e.g. 400 validation or 502 speech provider outage):
        // increment retryCount and mark syncStatus: 'FAILED' without dropping student's audio
        const nextRetryCount = (item.retryCount ?? 0) + 1;
        const message =
          err instanceof Error ? err.message : 'Unable to sync recording right now.';
        await updatePendingAttemptStatus(item.id, {
          retryCount: nextRetryCount,
          syncStatus: 'FAILED',
          lastError: message,
        }).catch(() => {});
        failedCount += 1;
      }
    }

    const remainingCount = await countPendingAttempts(studentId);
    emitPendingSyncChanged(studentId);

    return {
      syncedCount,
      failedCount,
      remainingCount,
      ...(latestStudent ? { latestStudent } : {}),
      ...(latestRewards !== undefined ? { latestRewards } : {}),
    };
  })();

  activeSyncLocks.set(studentId, runPromise);
  try {
    return await runPromise;
  } finally {
    activeSyncLocks.delete(studentId);
  }
}
