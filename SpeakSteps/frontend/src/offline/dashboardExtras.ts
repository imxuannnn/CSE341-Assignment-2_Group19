/**
 * Shared offline helpers (not tied to any one module).
 *
 * Stores extra per-student sections (accessibility preferences, lesson plans, reward summary, ...)
 * in the existing IndexedDB `speaksteps-offline` -> `dashboardCache` store, in a SEPARATE record
 * (key `<studentId>::extras`) so it never collides with the dashboard record that lib/offlineDb.ts
 * owns. Uses `openOfflineDb()` from `lib/offlineDb.ts` so the v3 schema is always initialized first.
 */
import { openOfflineDb } from '../lib/offlineDb.ts';

const STORE = 'dashboardCache';

export interface CachedSection<T> {
  data: T;
  updatedAt: string;
}

interface ExtrasRecord {
  studentId: string; // keyPath of dashboardCache
  sections: Record<string, CachedSection<unknown>>;
}

const recordKey = (studentId: string) => `${studentId}::extras`;

async function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openOfflineDb();
    if (db.objectStoreNames.contains(STORE)) return db;
    db.close();
    return null;
  } catch {
    return null;
  }
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCachedSection<T>(
  studentId: string,
  section: string,
): Promise<CachedSection<T> | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const rec = (await wrap(
      db.transaction(STORE, 'readonly').objectStore(STORE).get(recordKey(studentId)),
    )) as ExtrasRecord | undefined;
    return (rec?.sections[section] as CachedSection<T> | undefined) ?? null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function saveCachedSection<T>(
  studentId: string,
  section: string,
  data: T,
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const getReq = store.get(recordKey(studentId));
      getReq.onsuccess = () => {
        const existing = getReq.result as ExtrasRecord | undefined;
        const next: ExtrasRecord = {
          studentId: recordKey(studentId),
          sections: {
            ...(existing?.sections ?? {}),
            [section]: { data, updatedAt: new Date().toISOString() },
          },
        };
        store.put(next);
      };
      getReq.onerror = () => reject(getReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Caching is best effort; never break the UI.
  } finally {
    db.close();
  }
}

export interface CachedResult<T> {
  data: T;
  source: 'network' | 'cache';
  updatedAt: string;
}

/**
 * Network first; on any failure fall back to the cached copy. Successful responses refresh the cache.
 * Throws only when the network failed AND nothing is cached.
 */
export async function fetchWithCache<T>(
  studentId: string,
  section: string,
  fetcher: () => Promise<T>,
): Promise<CachedResult<T>> {
  try {
    const data = await fetcher();
    await saveCachedSection(studentId, section, data);
    return { data, source: 'network', updatedAt: new Date().toISOString() };
  } catch (err) {
    const cached = await loadCachedSection<T>(studentId, section);
    if (cached) return { data: cached.data, source: 'cache', updatedAt: cached.updatedAt };
    throw err;
  }
}
