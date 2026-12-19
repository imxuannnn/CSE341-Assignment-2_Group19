import type {
  LearningActivity,
  PracticeAttempt,
  StudentLessonActivity,
  StudentProfile,
} from '../types.ts';

const DB_NAME = 'speaksteps-offline';
// v2: adds the pronunciation lesson + media stores.
const DB_VERSION = 2;
const DASHBOARD_STORE = 'dashboardCache';
const PENDING_STORE = 'pendingAttempts';
const LESSON_STORE = 'lessonCache';
const MEDIA_STORE = 'mediaBlobs';

export interface DashboardCacheEntry {
  studentId: string;
  student: StudentProfile;
  className: string;
  activities: LearningActivity[];
  attempts: PracticeAttempt[];
  updatedAt: string;
}

/** A student's assigned pronunciation lessons, each with its targets. */
export interface LessonCacheEntry {
  studentId: string;
  activities: StudentLessonActivity[];
  updatedAt: string;
}

/** Downloaded reference audio / articulation image, keyed by its remote URL. */
export interface MediaBlobEntry {
  url: string;
  blob: Blob;
  cachedAt: string;
}

export interface PendingAttempt {
  id: string;
  studentId: string;
  activityId: string;
  spokenText: string;
  createdAt: string;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DASHBOARD_STORE)) {
        db.createObjectStore(DASHBOARD_STORE, { keyPath: 'studentId' });
      }
      if (!db.objectStoreNames.contains(PENDING_STORE)) {
        db.createObjectStore(PENDING_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LESSON_STORE)) {
        db.createObjectStore(LESSON_STORE, { keyPath: 'studentId' });
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'url' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openOfflineDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = operation(store);

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB operation failed.'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed.'));
        };
      }),
  );
}

export async function saveDashboardCache(entry: DashboardCacheEntry): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(DASHBOARD_STORE, 'readwrite', (store) => store.put(entry));
}

export async function getDashboardCache(
  studentId: string,
): Promise<DashboardCacheEntry | null> {
  if (!isIndexedDbAvailable()) return null;
  const result = await runTx<DashboardCacheEntry | undefined>(
    DASHBOARD_STORE,
    'readonly',
    (store) => store.get(studentId) as IDBRequest<DashboardCacheEntry | undefined>,
  );
  return result ?? null;
}

export async function queuePendingAttempt(
  attempt: Omit<PendingAttempt, 'id' | 'createdAt'>,
): Promise<PendingAttempt> {
  const entry: PendingAttempt = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    studentId: attempt.studentId,
    activityId: attempt.activityId,
    spokenText: attempt.spokenText,
    createdAt: new Date().toISOString(),
  };

  if (isIndexedDbAvailable()) {
    await runTx(PENDING_STORE, 'readwrite', (store) => store.put(entry));
  }
  return entry;
}

export async function getPendingAttempts(studentId?: string): Promise<PendingAttempt[]> {
  if (!isIndexedDbAvailable()) return [];
  const all = await runTx<PendingAttempt[]>(
    PENDING_STORE,
    'readonly',
    (store) => store.getAll() as IDBRequest<PendingAttempt[]>,
  );
  const filtered = studentId ? all.filter((item) => item.studentId === studentId) : all;
  return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function deletePendingAttempt(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(PENDING_STORE, 'readwrite', (store) => store.delete(id));
}

export async function countPendingAttempts(studentId: string): Promise<number> {
  const pending = await getPendingAttempts(studentId);
  return pending.length;
}

// --- Pronunciation lessons & media (offline playback) ---

export async function saveLessonCache(entry: LessonCacheEntry): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(LESSON_STORE, 'readwrite', (store) => store.put(entry));
}

export async function getLessonCache(studentId: string): Promise<LessonCacheEntry | null> {
  if (!isIndexedDbAvailable()) return null;
  const result = await runTx<LessonCacheEntry | undefined>(
    LESSON_STORE,
    'readonly',
    (store) => store.get(studentId) as IDBRequest<LessonCacheEntry | undefined>,
  );
  return result ?? null;
}

export async function getAllLessonCaches(): Promise<LessonCacheEntry[]> {
  if (!isIndexedDbAvailable()) return [];
  return runTx<LessonCacheEntry[]>(
    LESSON_STORE,
    'readonly',
    (store) => store.getAll() as IDBRequest<LessonCacheEntry[]>,
  );
}

export async function putMediaBlob(url: string, blob: Blob): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const entry: MediaBlobEntry = { url, blob, cachedAt: new Date().toISOString() };
  await runTx(MEDIA_STORE, 'readwrite', (store) => store.put(entry));
}

export async function getMediaBlob(url: string): Promise<Blob | null> {
  if (!isIndexedDbAvailable()) return null;
  const result = await runTx<MediaBlobEntry | undefined>(
    MEDIA_STORE,
    'readonly',
    (store) => store.get(url) as IDBRequest<MediaBlobEntry | undefined>,
  );
  return result?.blob ?? null;
}

export async function listMediaUrls(): Promise<string[]> {
  if (!isIndexedDbAvailable()) return [];
  const keys = await runTx<IDBValidKey[]>(MEDIA_STORE, 'readonly', (store) => store.getAllKeys());
  return keys.map(String);
}

export async function deleteMediaBlob(url: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(MEDIA_STORE, 'readwrite', (store) => store.delete(url));
}
