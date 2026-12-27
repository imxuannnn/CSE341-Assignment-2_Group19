import type { LearningActivity, PracticeAttempt, StudentProfile } from '../types.ts';

const DB_NAME = 'speaksteps-offline';
const DB_VERSION = 1;
const DASHBOARD_STORE = 'dashboardCache';
const PENDING_STORE = 'pendingAttempts';

export interface DashboardCacheEntry {
  studentId: string;
  student: StudentProfile;
  className: string;
  activities: LearningActivity[];
  attempts: PracticeAttempt[];
  updatedAt: string;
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
