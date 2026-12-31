import { apiFetch } from '../lib/api.ts';
import { fetchWithCache, loadCachedSection, saveCachedSection } from '../offline/dashboardExtras.ts';
import { normalizeSettings, type AccessibilitySettings } from './types.ts';

const SECTION = 'accessibility';

interface Response {
  studentId: string;
  settings: AccessibilitySettings;
}

/** Cached shape: `dirty` = changed while offline and not yet pushed to the server. */
export interface CachedAccessibility {
  settings: AccessibilitySettings;
  dirty: boolean;
}

export async function loadStudentSettings(
  studentId: string,
  token: string,
): Promise<{ settings: AccessibilitySettings; source: 'network' | 'cache' }> {
  // Push any offline edits first so the server never overwrites a newer local choice.
  const cached = await loadCachedSection<CachedAccessibility>(studentId, SECTION);
  if (cached?.data.dirty && navigator.onLine) {
    await saveStudentSettings(studentId, token, cached.data.settings).catch(() => undefined);
  }
  const res = await fetchWithCache<CachedAccessibility>(studentId, SECTION, async () => {
    const r = await apiFetch<Response>('/api/accessibility/me', {}, token);
    return { settings: normalizeSettings(r.settings), dirty: false };
  });
  return { settings: normalizeSettings(res.data.settings), source: res.source };
}

/** Saves to the server; on failure keeps the value in the offline cache flagged dirty. */
export async function saveStudentSettings(
  studentId: string,
  token: string,
  settings: AccessibilitySettings,
): Promise<'saved' | 'offline'> {
  await saveCachedSection<CachedAccessibility>(studentId, SECTION, { settings, dirty: true });
  try {
    await apiFetch<Response>('/api/accessibility/me', { method: 'PUT', body: JSON.stringify(settings) }, token);
    await saveCachedSection<CachedAccessibility>(studentId, SECTION, { settings, dirty: false });
    return 'saved';
  } catch (err) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    if (err instanceof TypeError) return 'offline'; // fetch network failure
    throw err;
  }
}

export const staffAccessibilityApi = {
  get: (studentId: string, token: string) =>
    apiFetch<Response>(`/api/accessibility/${studentId}`, {}, token).then((r) =>
      normalizeSettings(r.settings),
    ),
  update: (studentId: string, token: string, patch: Partial<AccessibilitySettings>) =>
    apiFetch<Response>(
      `/api/accessibility/${studentId}`,
      { method: 'PUT', body: JSON.stringify(patch) },
      token,
    ).then((r) => normalizeSettings(r.settings)),
};
