import type {
  ApiErrorBody,
  DifficultyLevel,
  LessonActivity,
  LessonActivityType,
  PronunciationTarget,
  StudentLessonActivity,
} from '../types.ts';

/** Error carrying the per-field messages the pronunciation API returns. */
export class PronunciationApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(url: string, token: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody> & T;
  if (!res.ok) {
    throw new PronunciationApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status}).`,
      res.status,
      data.fields ?? {},
    );
  }
  return data as T;
}

const STAFF = '/api/staff/pronunciation';
const STUDENT = '/api/student/pronunciation';

export const ACTIVITY_TYPE_LABELS: Record<LessonActivityType, string> = {
  WORD: 'Word practice',
  PHONEME: 'Single sound',
  MINIMAL_PAIR: 'Sound pairs',
  SENTENCE: 'Short sentence',
};

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

/** Mirrors backend/src/pronunciation/media.ts. */
export const AUDIO_ACCEPT = 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm';
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface ActivityFormValues {
  title: string;
  description: string;
  activityType: LessonActivityType;
  difficultyLevel: DifficultyLevel;
  classIds: string[];
}

export interface TargetFormValues {
  targetText: string;
  phonemes: string;
  articulationGuidance: string;
}

export const teacherPronunciationApi = {
  list: (token: string) =>
    request<{ activities: LessonActivity[] }>(`${STAFF}/activities`, token).then((r) => r.activities),
  get: (token: string, id: string) =>
    request<{ activity: LessonActivity }>(`${STAFF}/activities/${id}`, token).then((r) => r.activity),
  create: (token: string, values: ActivityFormValues) =>
    request<{ activity: LessonActivity }>(`${STAFF}/activities`, token, {
      method: 'POST',
      body: JSON.stringify(values),
    }).then((r) => r.activity),
  update: (token: string, id: string, values: Partial<ActivityFormValues>) =>
    request<{ activity: LessonActivity }>(`${STAFF}/activities/${id}`, token, {
      method: 'PATCH',
      body: JSON.stringify(values),
    }).then((r) => r.activity),
  remove: (token: string, id: string) =>
    request<{ ok: true }>(`${STAFF}/activities/${id}`, token, { method: 'DELETE' }),
  setPublished: (token: string, id: string, published: boolean) =>
    request<{ activity: LessonActivity }>(
      `${STAFF}/activities/${id}/${published ? 'publish' : 'unpublish'}`,
      token,
      { method: 'POST' },
    ).then((r) => r.activity),

  addTarget: (token: string, activityId: string, values: TargetFormValues) =>
    request<{ target: PronunciationTarget }>(`${STAFF}/activities/${activityId}/targets`, token, {
      method: 'POST',
      body: JSON.stringify(values),
    }).then((r) => r.target),
  updateTarget: (token: string, targetId: string, values: Partial<TargetFormValues>) =>
    request<{ target: PronunciationTarget }>(`${STAFF}/targets/${targetId}`, token, {
      method: 'PATCH',
      body: JSON.stringify(values),
    }).then((r) => r.target),
  removeTarget: (token: string, targetId: string) =>
    request<{ ok: true }>(`${STAFF}/targets/${targetId}`, token, { method: 'DELETE' }),
  reorderTargets: (token: string, activityId: string, targetIds: string[]) =>
    request<{ activity: LessonActivity }>(`${STAFF}/activities/${activityId}/targets/order`, token, {
      method: 'PUT',
      body: JSON.stringify({ targetIds }),
    }).then((r) => r.activity),
  uploadMedia: (token: string, targetId: string, kind: 'audio' | 'image', file: File) =>
    request<{ target: PronunciationTarget }>(`${STAFF}/targets/${targetId}/${kind}`, token, {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    }).then((r) => r.target),
  removeMedia: (token: string, targetId: string, kind: 'audio' | 'image') =>
    request<{ target: PronunciationTarget }>(`${STAFF}/targets/${targetId}/${kind}`, token, {
      method: 'DELETE',
    }).then((r) => r.target),
};

export const studentPronunciationApi = {
  list: (token: string) =>
    request<{ activities: StudentLessonActivity[] }>(`${STUDENT}/activities`, token).then(
      (r) => r.activities,
    ),
  get: (token: string, id: string) =>
    request<{ activity: StudentLessonActivity }>(`${STUDENT}/activities/${id}`, token).then(
      (r) => r.activity,
    ),
};

/** Same rules the server applies on publish. */
export function publishBlockers(activity: LessonActivity): string[] {
  const targets = activity.targets ?? [];
  if (targets.length === 0) return ['Add at least one target word.'];
  const missing = targets.filter((t) => !t.referenceAudioUrl).map((t) => `"${t.targetText}"`);
  return missing.length > 0 ? [`Upload reference audio for ${missing.join(', ')}.`] : [];
}
