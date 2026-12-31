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
const ADMIN = '/api/admin/pronunciation';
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

export type MediaKind = 'image' | 'video';

/** Mirrors backend/src/pronunciation/media.ts. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
export const VIDEO_ACCEPT = 'video/mp4,video/webm';
export const MAX_MEDIA_BYTES: Record<MediaKind, number> = {
  image: 5 * 1024 * 1024,
  video: 20 * 1024 * 1024,
};
export const MEDIA_LABELS: Record<MediaKind, string> = {
  image: 'Image',
  video: 'Video',
};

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
  referenceVideoLink: string;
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
  uploadMedia: (token: string, targetId: string, kind: MediaKind, file: File) =>
    request<{ target: PronunciationTarget }>(`${STAFF}/targets/${targetId}/${kind}`, token, {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    }).then((r) => r.target),
  removeMedia: (token: string, targetId: string, kind: MediaKind) =>
    request<{ target: PronunciationTarget }>(`${STAFF}/targets/${targetId}/${kind}`, token, {
      method: 'DELETE',
    }).then((r) => r.target),
};

export const adminPronunciationApi = {
  listAll: (token: string) =>
    request<{ activities: LessonActivity[] }>(`${ADMIN}/activities`, token).then((r) => r.activities),
  approve: (token: string, id: string) =>
    request<{ activity: LessonActivity }>(`${ADMIN}/activities/${id}/approve`, token, {
      method: 'POST',
    }).then((r) => r.activity),
  unapprove: (token: string, id: string) =>
    request<{ activity: LessonActivity }>(`${ADMIN}/activities/${id}/unapprove`, token, {
      method: 'POST',
    }).then((r) => r.activity),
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

/** True for a saved YouTube link (the server stores every YouTube link in this form). */
export const isYouTubeLink = (link: string | undefined): boolean =>
  Boolean(link?.startsWith('https://www.youtube.com/watch?v='));

/** How to show a saved video link. The server stores only these forms (see normalizeVideoLink). */
export function videoLinkPlayer(link: string): { kind: 'embed' | 'file'; src: string } {
  const youtube = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(link);
  if (youtube) {
    return { kind: 'embed', src: `https://www.youtube-nocookie.com/embed/${youtube[1]}?rel=0&playsinline=1` };
  }
  const drive = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view$/.exec(link);
  if (drive) return { kind: 'embed', src: `https://drive.google.com/file/d/${drive[1]}/preview` };
  return { kind: 'file', src: link };
}

/** Same rules the server applies on publish. */
export function publishBlockers(activity: LessonActivity): string[] {
  return (activity.targets ?? []).length === 0 ? ['Add at least one target word.'] : [];
}
