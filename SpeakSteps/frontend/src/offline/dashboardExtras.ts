/**
 * Shared offline helpers (not tied to any one module).
 *
 * Stores extra per-student sections (accessibility preferences, lesson plans, reward summary, ...)
 * in the existing IndexedDB `speaksteps-offline` -> `dashboardCache` store, in a SEPARATE record
 * (key `<studentId>::extras`) so it never collides with the dashboard record that lib/offlineDb.ts
 * owns. The DB is opened without a version, so this file never triggers or conflicts with schema upgrades.
 */

const DB_NAME = 'speaksteps-offline';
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

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME);
    // Database does not exist yet: abort so we do not create an empty v1 database.
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => {
      const db = req.result;
      if (db.objectStoreNames.contains(STORE)) resolve(db);
      else {
        db.close();
        resolve(null);
      }
    };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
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
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = (await wrap(store.get(recordKey(studentId)))) as ExtrasRecord | undefined;
    const next: ExtrasRecord = {
      studentId: recordKey(studentId),
      sections: {
        ...(existing?.sections ?? {}),
        [section]: { data, updatedAt: new Date().toISOString() },
      },
    };
    await wrap(store.put(next));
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
