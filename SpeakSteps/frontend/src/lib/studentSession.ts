import { OFFLINE_SESSION_TOKEN } from './api.ts';
import type { AuthSession } from '../types.ts';

/**
 * Keeps a student signed in when the page is refreshed, including offline.
 *
 * sessionStorage, not localStorage, on purpose: tablets are shared, so closing the tab signs the
 * student out. The PIN is never stored, and staff sessions are not kept.
 */
const KEY = 'speaksteps-student-session';

function isExpired(token: string): boolean {
  if (token === OFFLINE_SESSION_TOKEN) return false; // Opens saved lessons only; ends with the tab.
  try {
    const payload = token.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload)) as { exp?: unknown };
    return typeof exp !== 'number' || Date.now() > exp;
  } catch {
    return true;
  }
}

export function saveStudentSession(session: AuthSession): void {
  if (session.role !== 'Student' || !session.studentProfile) return;
  // The student screens don't need these staff-only details.
  const studentProfile = { ...session.studentProfile, guardianContact: '', teacherNotes: '' };
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...session, studentProfile }));
  } catch {
    // Storage unavailable: the student just signs in again after a refresh.
  }
}

export function loadStudentSession(): AuthSession | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as AuthSession | null;
    if (session?.role === 'Student' && session.studentProfile && !isExpired(session.token)) {
      return session;
    }
  } catch {
    // Unreadable: treat as signed out.
  }
  clearStudentSession();
  return null;
}

export function clearStudentSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}
