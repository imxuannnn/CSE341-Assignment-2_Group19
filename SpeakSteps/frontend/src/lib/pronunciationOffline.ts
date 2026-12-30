import { useEffect, useState } from 'react';
import {
  deleteMediaBlob,
  getAllLessonCaches,
  getLessonCache,
  getMediaBlob,
  listMediaUrls,
  putMediaBlob,
  saveLessonCache,
} from './offlineDb.ts';
import { PronunciationApiError, studentPronunciationApi } from './pronunciationApi.ts';
import type { StudentLessonActivity } from '../types.ts';

export interface LessonLoadResult {
  activities: StudentLessonActivity[];
  /** 'cache' = served from IndexedDB because the network or server was unavailable. */
  source: 'network' | 'cache';
}

function videoUrls(activities: StudentLessonActivity[]): string[] {
  // `referenceVideoUrl` is missing from lessons cached before videos existed.
  const urls = activities.flatMap((a) => (a.targets ?? []).map((t) => t.referenceVideoUrl));
  return [...new Set(urls.filter(Boolean))];
}

function imageUrls(activities: StudentLessonActivity[]): string[] {
  const urls = new Set<string>();
  for (const a of activities) {
    for (const t of a.targets ?? []) {
      if (t.articulationImageUrl) urls.add(t.articulationImageUrl);
    }
  }
  return [...urls];
}

async function downloadMedia(url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    await putMediaBlob(url, await res.blob());
  } catch {
    // Keep going; the file is retried on the next sync.
  }
}

/** Downloads any pictures not yet stored. Media URLs are unique per upload, so stored ones never go stale. */
async function cacheMedia(activities: StudentLessonActivity[]): Promise<void> {
  const have = new Set(await listMediaUrls());
  const missing = imageUrls(activities).filter((u) => !have.has(u));
  await Promise.all(missing.map(downloadMedia));
}

const videosInProgress = new Set<string>();

/** Videos are large, so they download one at a time and never hold up showing the lessons. */
async function cacheVideos(activities: StudentLessonActivity[]): Promise<void> {
  const have = new Set(await listMediaUrls());
  for (const url of videoUrls(activities)) {
    if (have.has(url) || videosInProgress.has(url)) continue;
    videosInProgress.add(url);
    await downloadMedia(url);
    videosInProgress.delete(url);
  }
}

/** Removes media no cached lesson (for any student on this device) refers to. */
async function pruneMedia(): Promise<void> {
  const caches = await getAllLessonCaches();
  const keep = new Set(
    caches.flatMap((c) => [...imageUrls(c.activities), ...videoUrls(c.activities)]),
  );
  const stored = await listMediaUrls();
  await Promise.all(stored.filter((u) => !keep.has(u)).map((u) => deleteMediaBlob(u)));
}

/**
 * Fetches the student's assigned lessons, reusing cached details whose `updatedAt` is unchanged,
 * and stores lessons + images in IndexedDB for offline use. Videos follow in the background.
 */
export async function syncStudentLessons(
  studentId: string,
  token: string,
): Promise<StudentLessonActivity[]> {
  const summaries = await studentPronunciationApi.list(token);
  const cached = await getLessonCache(studentId).catch(() => null);
  const cachedById = new Map((cached?.activities ?? []).map((a) => [a.id, a]));

  const activities = await Promise.all(
    summaries.map(async (summary) => {
      const prev = cachedById.get(summary.id);
      // The count check refreshes lessons cached when words without audio were still hidden.
      if (
        prev?.targets &&
        prev.updatedAt === summary.updatedAt &&
        prev.targets.length === summary.targetCount
      ) {
        return prev;
      }
      return studentPronunciationApi.get(token, summary.id);
    }),
  );

  await saveLessonCache({ studentId, activities, updatedAt: new Date().toISOString() }).catch(
    () => {},
  );
  await cacheMedia(activities).catch(() => {});
  await pruneMedia().catch(() => {});
  void cacheVideos(activities).catch(() => {});
  return activities;
}

/** No connection, or the server/database is down (5xx). Not 4xx: e.g. an expired session must not show lessons. */
function isUnavailable(err: unknown): boolean {
  return (
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    err instanceof TypeError ||
    (err instanceof PronunciationApiError && err.status >= 500)
  );
}

/** Online: sync and return fresh lessons. Offline (or server unavailable): return cached lessons. */
export async function loadStudentLessons(
  studentId: string,
  token: string,
): Promise<LessonLoadResult> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      return { activities: await syncStudentLessons(studentId, token), source: 'network' };
    } catch (err) {
      if (!isUnavailable(err)) throw err;
    }
  }
  const cached = await getLessonCache(studentId).catch(() => null);
  return { activities: cached?.activities ?? [], source: 'cache' };
}

/**
 * Resolves a media URL to a local blob: URL when it is stored in IndexedDB (so it plays offline),
 * otherwise returns the remote URL.
 */
export function useOfflineMediaUrl(url: string): { src: string; ready: boolean } {
  const [state, setState] = useState<{ for: string; src: string }>({ for: '', src: '' });

  useEffect(() => {
    if (!url) {
      setState({ for: url, src: '' });
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    void getMediaBlob(url)
      .catch(() => null)
      .then((blob) => {
        if (cancelled) return;
        if (blob) objectUrl = URL.createObjectURL(blob);
        setState({ for: url, src: objectUrl ?? url });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  const ready = state.for === url;
  return { src: ready ? state.src : '', ready };
}
