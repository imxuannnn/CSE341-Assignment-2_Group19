import { apiFetch } from './api.ts';
import {
  deletePendingAttempt,
  getPendingAttempts,
  queuePendingAttempt,
} from './offlineDb.ts';
import type { PracticeAttempt, StudentProfile } from '../types.ts';

export interface FeedbackResponse {
  attempt: PracticeAttempt;
  student: StudentProfile;
}

export type SubmitAttemptResult =
  | { queued: false; data: FeedbackResponse }
  | { queued: true; pendingId: string };

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  return false;
}

/**
 * Submit a pronunciation attempt online, or save it in IndexedDB when offline.
 */
export async function submitPronunciationAttempt(params: {
  studentId: string;
  activityId: string;
  spokenText: string;
  token: string;
}): Promise<SubmitAttemptResult> {
  const { studentId, activityId, spokenText, token } = params;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const queued = await queuePendingAttempt({ studentId, activityId, spokenText });
    return { queued: true, pendingId: queued.id };
  }

  try {
    const data = await apiFetch<FeedbackResponse>(
      '/api/student/pronunciation-feedback',
      {
        method: 'POST',
        body: JSON.stringify({ activityId, spokenText }),
      },
      token,
    );
    return { queued: false, data };
  } catch (err) {
    if (isNetworkError(err)) {
      const queued = await queuePendingAttempt({ studentId, activityId, spokenText });
      return { queued: true, pendingId: queued.id };
    }
    throw err;
  }
}

/**
 * Sync all queued offline attempts for a student back to Express -> Supabase.
 */
export async function syncPendingAttempts(
  studentId: string,
  token: string,
): Promise<{ syncedCount: number; remainingCount: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pending = await getPendingAttempts(studentId);
    return { syncedCount: 0, remainingCount: pending.length };
  }

  const pending = await getPendingAttempts(studentId);
  let syncedCount = 0;

  for (const item of pending) {
    try {
      await apiFetch<FeedbackResponse>(
        '/api/student/pronunciation-feedback',
        {
          method: 'POST',
          body: JSON.stringify({
            activityId: item.activityId,
            spokenText: item.spokenText,
          }),
        },
        token,
      );
      await deletePendingAttempt(item.id);
      syncedCount += 1;
    } catch (err) {
      // Stop on network failure and keep remaining attempts queued for next reconnect
      if (isNetworkError(err)) {
        break;
      }
      // Drop permanently invalid attempts (e.g. deleted activity) so the queue doesn't stall
      await deletePendingAttempt(item.id);
    }
  }

  const remaining = await getPendingAttempts(studentId);
  return { syncedCount, remainingCount: remaining.length };
}
