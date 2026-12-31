import { apiFetch, assertOnlineSession } from './api.ts';
import type { StudentRewardsOverviewDto } from './rewardsApi.ts';
import type {
  AssessmentAttemptResponseDto,
  AssessmentStatus,
  PhonemeScoreDto,
  StudentFeedbackDto,
  StudentProfile,
  WordScoreDto,
} from '../types.ts';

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

export interface SubmitAudioAttemptResponse {
  attempt: AssessmentAttemptResponseDto;
  assessment: AssessmentSummaryDto;
  feedback: StudentFeedbackDto;
  student: StudentProfile;
  rewards: StudentRewardsOverviewDto | null;
  idempotentReplay?: boolean;
}

/**
 * Submit a recorded 16kHz mono PCM WAV pronunciation attempt via multipart/form-data.
 */
export async function submitAudioAttempt(
  token: string,
  formData: FormData,
): Promise<SubmitAudioAttemptResponse> {
  return apiFetch<SubmitAudioAttemptResponse>(
    '/api/assessments/attempts',
    {
      method: 'POST',
      body: formData,
    },
    token,
  );
}

/**
 * Fetch pronunciation assessment attempt history for the signed-in user/student,
 * optionally filtered to a specific learning activity.
 */
export async function fetchAssessmentHistory(
  token: string,
  activityId?: string,
): Promise<{ attempts: AssessmentAttemptResponseDto[] }> {
  const query = activityId
    ? `?activityId=${encodeURIComponent(activityId)}`
    : '';
  return apiFetch<{ attempts: AssessmentAttemptResponseDto[] }>(
    `/api/assessments/history${query}`,
    {},
    token,
  );
}

/**
 * Fetch full details for a single pronunciation assessment attempt.
 */
export async function fetchAssessmentAttempt(
  token: string,
  attemptId: string,
): Promise<{ attempt: AssessmentAttemptResponseDto }> {
  return apiFetch<{ attempt: AssessmentAttemptResponseDto }>(
    `/api/assessments/attempts/${encodeURIComponent(attemptId)}`,
    {},
    token,
  );
}

/**
 * Fetch the stored audio recording for an attempt with Bearer authentication
 * and return an object URL suitable for `<audio>` playback.
 * Remember to call `URL.revokeObjectURL(url)` when done playing.
 */
export async function fetchRecordingBlobUrl(
  token: string,
  attemptId: string,
): Promise<string> {
  assertOnlineSession(token);
  const res = await fetch(
    `/api/assessments/recordings/${encodeURIComponent(attemptId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const message =
      typeof data?.error === 'string'
        ? data.error
        : `Failed to load audio recording (${res.status}).`;
    throw new Error(message);
  }

  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
