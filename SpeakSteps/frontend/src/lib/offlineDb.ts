import type {
  LearningActivity,
  PracticeAttempt,
  StudentLessonActivity,
  StudentProfile,
  SyncStatus,
} from '../types.ts';

const DB_NAME = 'speaksteps-offline';
// v3: unifies binary audio pendingAttempts (+ indexes) with pronunciation lessonCache + mediaBlobs.
const DB_VERSION = 3;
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

/** Downloaded articulation image / reference video, keyed by its remote URL. */
export interface MediaBlobEntry {
  url: string;
  blob: Blob;
  cachedAt: string;
}

/**
 * Legacy v1 text-only offline attempt (preserved for backwards compatibility).
 */
export interface PendingAttempt {
  id: string;
  kind?: 'text';
  studentId: string;
  activityId: string;
  spokenText: string;
  createdAt: string;
}

/**
 * Phase 5 v2 binary audio recording queued in IndexedDB while offline.
 */
export interface PendingAudioAttempt {
  id: string; // clientAttemptId UUID
  kind: 'audio';
  studentId: string;
  activityId: string;
  word: string;
  locale: string;
  audioBlob: Blob;
  mimeType: string;
  durationMs: number;
  recordedAt: string;
  attemptStatus: 'Pending Sync';
  assessmentStatus: 'Pending Assessment';
  syncStatus: SyncStatus;
  retryCount: number;
  lastError?: string;
}

export type AnyPendingAttemptRecord = PendingAudioAttempt | PendingAttempt;

export interface SavePendingAudioAttemptInput {
  id: string;
  studentId: string;
  activityId: string;
  word: string;
  locale?: string;
  audioBlob: Blob;
  mimeType?: string;
  durationMs: number;
  recordedAt: string;
  syncStatus?: SyncStatus;
  retryCount?: number;
  lastError?: string;
}

export interface UpdatePendingAttemptStatusInput {
  syncStatus?: SyncStatus;
  retryCount?: number;
  lastError?: string;
}

export function isPendingAudioAttempt(
  record: unknown,
): record is PendingAudioAttempt {
  if (!record || typeof record !== 'object') return false;
  const candidate = record as Partial<PendingAudioAttempt>;
  return (
    candidate.kind === 'audio' &&
    typeof candidate.id === 'string' &&
    typeof candidate.studentId === 'string' &&
    typeof candidate.activityId === 'string' &&
    candidate.audioBlob instanceof Blob
  );
}

function isLegacyTextPendingAttempt(record: unknown): record is PendingAttempt {
  if (!record || typeof record !== 'object') return false;
  if (isPendingAudioAttempt(record)) return false;
  const candidate = record as Partial<PendingAttempt>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.studentId === 'string' &&
    typeof candidate.activityId === 'string' &&
    typeof candidate.spokenText === 'string'
  );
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
      const upgradeTx = request.transaction;

      if (!db.objectStoreNames.contains(DASHBOARD_STORE)) {
        db.createObjectStore(DASHBOARD_STORE, { keyPath: 'studentId' });
      }

      let pendingStore: IDBObjectStore | null = null;
      if (!db.objectStoreNames.contains(PENDING_STORE)) {
        pendingStore = db.createObjectStore(PENDING_STORE, { keyPath: 'id' });
      } else if (upgradeTx) {
        pendingStore = upgradeTx.objectStore(PENDING_STORE);
      }

      if (pendingStore) {
        if (!pendingStore.indexNames.contains('byStudentId')) {
          pendingStore.createIndex('byStudentId', 'studentId', { unique: false });
        }
        if (!pendingStore.indexNames.contains('byActivityId')) {
          pendingStore.createIndex('byActivityId', 'activityId', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(LESSON_STORE)) {
        db.createObjectStore(LESSON_STORE, { keyPath: 'studentId' });
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'url' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB.'));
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

        let resultValue: T;
        request.onsuccess = () => {
          resultValue = request.result;
        };
        request.onerror = () => {
          reject(request.error ?? new Error('IndexedDB operation failed.'));
        };
        tx.oncomplete = () => {
          db.close();
          resolve(resultValue);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed.'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
        };
      }),
  );
}

export async function saveDashboardCache(
  entry: DashboardCacheEntry,
): Promise<void> {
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
    (store) =>
      store.get(studentId) as IDBRequest<DashboardCacheEntry | undefined>,
  );
  return result ?? null;
}

/**
 * Save or overwrite a binary audio recording attempt in IndexedDB (`pendingAttempts` v2).
 */
export async function savePendingAudioAttempt(
  input: SavePendingAudioAttemptInput,
): Promise<PendingAudioAttempt> {
  const entry: PendingAudioAttempt = {
    id: input.id,
    kind: 'audio',
    studentId: input.studentId,
    activityId: input.activityId,
    word: input.word,
    locale: input.locale ?? 'en-US',
    audioBlob: input.audioBlob,
    mimeType: input.mimeType || input.audioBlob.type || 'audio/wav',
    durationMs: input.durationMs,
    recordedAt: input.recordedAt,
    attemptStatus: 'Pending Sync',
    assessmentStatus: 'Pending Assessment',
    syncStatus: input.syncStatus ?? 'PENDING',
    retryCount: input.retryCount ?? 0,
    ...(input.lastError !== undefined ? { lastError: input.lastError } : {}),
  };

  if (isIndexedDbAvailable()) {
    await runTx(PENDING_STORE, 'readwrite', (store) => store.put(entry));
  }
  return entry;
}

/**
 * Retrieve pending binary audio attempts for a student (optionally filtered by activityId),
 * sorted chronologically (oldest -> newest) for deterministic FIFO sync replay.
 */
export async function getPendingAudioAttempts(
  studentId: string,
  activityId?: string,
): Promise<PendingAudioAttempt[]> {
  if (!isIndexedDbAvailable()) return [];
  const all = await runTx<unknown[]>(
    PENDING_STORE,
    'readonly',
    (store) => store.getAll() as IDBRequest<unknown[]>,
  );

  return all
    .filter(isPendingAudioAttempt)
    .filter(
      (item) =>
        item.studentId === studentId &&
        item.syncStatus !== 'SYNCED' &&
        (!activityId || item.activityId === activityId),
    )
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

/**
 * Update retryCount, syncStatus, or lastError on an existing queued audio attempt.
 */
export async function updatePendingAttemptStatus(
  id: string,
  patch: UpdatePendingAttemptStatusInput,
): Promise<PendingAudioAttempt | null> {
  if (!isIndexedDbAvailable()) return null;

  const existing = await runTx<unknown>(
    PENDING_STORE,
    'readonly',
    (store) => store.get(id) as IDBRequest<unknown>,
  );

  if (!isPendingAudioAttempt(existing)) {
    return null;
  }

  const updated: PendingAudioAttempt = {
    ...existing,
    ...(patch.syncStatus !== undefined ? { syncStatus: patch.syncStatus } : {}),
    ...(patch.retryCount !== undefined ? { retryCount: patch.retryCount } : {}),
    ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
  };

  await runTx(PENDING_STORE, 'readwrite', (store) => store.put(updated));
  return updated;
}

/**
 * Remove a pending attempt (audio or legacy text) from IndexedDB once synced or discarded.
 */
export async function removePendingAttempt(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx(PENDING_STORE, 'readwrite', (store) => store.delete(id));
}

/**
 * Legacy v1 text-only queue helper (preserved for backwards compatibility).
 */
export async function queuePendingAttempt(
  attempt: Omit<PendingAttempt, 'id' | 'createdAt'>,
): Promise<PendingAttempt> {
  const entry: PendingAttempt = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: 'text',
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

/**
 * Legacy v1 text-only reader (ignores binary audio records so legacy text sync stays compatible).
 */
export async function getPendingAttempts(
  studentId?: string,
): Promise<PendingAttempt[]> {
  if (!isIndexedDbAvailable()) return [];
  const all = await runTx<unknown[]>(
    PENDING_STORE,
    'readonly',
    (store) => store.getAll() as IDBRequest<unknown[]>,
  );
  const textOnly = all.filter(isLegacyTextPendingAttempt);
  const filtered = studentId
    ? textOnly.filter((item) => item.studentId === studentId)
    : textOnly;
  return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export const deletePendingAttempt = removePendingAttempt;

/**
 * Count all unsynced pending attempts (v2 binary audio + any legacy v1 text records) for a student.
 */
export async function countPendingAttempts(studentId: string): Promise<number> {
  if (!isIndexedDbAvailable()) return 0;
  const [audioPending, legacyTextPending] = await Promise.all([
    getPendingAudioAttempts(studentId),
    getPendingAttempts(studentId),
  ]);
  return audioPending.length + legacyTextPending.length;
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
