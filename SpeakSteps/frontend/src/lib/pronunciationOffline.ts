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
import { studentPronunciationApi } from './pronunciationApi.ts';
import type { StudentLessonActivity } from '../types.ts';

export interface LessonLoadResult {
  activities: StudentLessonActivity[];
  /** 'cache' = served from IndexedDB because the network was unavailable. */
  source: 'network' | 'cache';
}

function mediaUrls(activities: StudentLessonActivity[]): string[] {
  const urls = new Set<string>();
  for (const a of activities) {
    for (const t of a.targets ?? []) {
      if (t.referenceAudioUrl) urls.add(t.referenceAudioUrl);
      if (t.articulationImageUrl) urls.add(t.articulationImageUrl);
    }
  }
  return [...urls];
}

/** Downloads any media not yet stored. Media URLs are unique per upload, so stored ones never go stale. */
async function cacheMedia(activities: StudentLessonActivity[]): Promise<void> {
  const have = new Set(await listMediaUrls());
  const missing = mediaUrls(activities).filter((u) => !have.has(u));
  await Promise.all(
    missing.map(async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        await putMediaBlob(url, await res.blob());
      } catch {
        // Keep going; the file is retried on the next sync.
      }
    }),
  );
}

/** Removes media no cached lesson (for any student on this device) refers to. */
async function pruneMedia(): Promise<void> {
  const caches = await getAllLessonCaches();
  const keep = new Set(caches.flatMap((c) => mediaUrls(c.activities)));
  const stored = await listMediaUrls();
  await Promise.all(stored.filter((u) => !keep.has(u)).map((u) => deleteMediaBlob(u)));
}

/**
 * Fetches the student's assigned lessons, reusing cached details whose `updatedAt` is unchanged,
 * and stores lessons + audio + images in IndexedDB for offline use.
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
      if (prev?.targets && prev.updatedAt === summary.updatedAt) return prev;
      return studentPronunciationApi.get(token, summary.id);
    }),
  );

  await saveLessonCache({ studentId, activities, updatedAt: new Date().toISOString() }).catch(
    () => {},
  );
  await cacheMedia(activities).catch(() => {});
  await pruneMedia().catch(() => {});
  return activities;
}

function isNetworkFailure(err: unknown): boolean {
  return (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
}

/** Online: sync and return fresh lessons. Offline (or network failure): return cached lessons. */
export async function loadStudentLessons(
  studentId: string,
  token: string,
): Promise<LessonLoadResult> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      return { activities: await syncStudentLessons(studentId, token), source: 'network' };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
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
