import { ApiHttpError, OFFLINE_SESSION_TOKEN } from './api.ts';
import type { AuthSession, StudentDirectoryEntry, StudentProfile } from '../types.ts';

/**
 * Lets a student who has signed in online on this device sign in again without internet.
 *
 * Only a salted, slow hash of the PIN is stored, never the PIN or a login token. A 4-digit PIN can
 * still be guessed by someone who copies this data, so an offline session only opens lessons saved
 * on this device: reaching the server always needs an online sign-in.
 */
const KEY = 'speaksteps-offline-logins';
const HASH_ITERATIONS = 310_000;
export const MAX_WRONG_PINS = 5;
export const LOCK_MINUTES = 5;

interface SavedLogin {
  entry: StudentDirectoryEntry;
  profile: StudentProfile;
  salt: string;
  pinHash: string;
  wrongPins: number;
  lockedUntil: number;
}

export type OfflineLoginResult = { ok: true; session: AuthSession } | { ok: false; error: string };

function readAll(): Record<string, SavedLogin> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return saved && typeof saved === 'object' ? (saved as Record<string, SavedLogin>) : {};
  } catch {
    return {};
  }
}

function writeAll(logins: Record<string, SavedLogin>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(logins));
  } catch {
    // Storage unavailable: the student can still sign in online.
  }
}

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function hashPin(pin: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: HASH_ITERATIONS },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

/** No connection, or the server/database is down (5xx). A wrong PIN (401) is not "unavailable". */
export function isServerUnavailable(err: unknown): boolean {
  if (err instanceof ApiHttpError) return err.status >= 500;
  return err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine);
}

/** Call after a successful online sign-in. */
export async function rememberStudentLogin(
  entry: StudentDirectoryEntry,
  profile: StudentProfile,
  pin: string,
): Promise<void> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const pinHash = await hashPin(pin, salt);
  writeAll({
    ...readAll(),
    [profile.id]: {
      entry: { ...entry, name: profile.name, avatar: profile.avatar, pinSet: true },
      // The student screens don't need these staff-only details.
      profile: { ...profile, guardianContact: '', teacherNotes: '' },
      salt,
      pinHash,
      wrongPins: 0,
      lockedUntil: 0,
    },
  });
}

/**
 * Call when the server refuses a PIN. If it is the PIN saved here, the teacher has changed it,
 * so the old one must stop working offline too.
 */
export async function forgetLoginIfPinChanged(studentId: string, refusedPin: string): Promise<void> {
  const saved = readAll()[studentId];
  if (!saved || (await hashPin(refusedPin, saved.salt)) !== saved.pinHash) return;
  const logins = readAll();
  delete logins[studentId];
  writeAll(logins);
}

/** Students who can sign in without internet on this device. */
export function listOfflineStudents(): StudentDirectoryEntry[] {
  return Object.values(readAll())
    .map((login) => login.entry)
    .sort((a, b) => a.studentId.localeCompare(b.studentId));
}

/** Same matching as the server's student lookup, over the students saved on this device. */
export function findOfflineStudent(query: string): StudentDirectoryEntry | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    listOfflineStudents().find(
      (s) => s.studentId.toLowerCase() === q || s.name.toLowerCase().includes(q),
    ) ?? null
  );
}

export async function signInOffline(studentId: string, pin: string): Promise<OfflineLoginResult> {
  const saved = readAll()[studentId];
  if (!saved) {
    return {
      ok: false,
      error: 'No internet right now. Sign in once with internet on this device first.',
    };
  }
  if (Date.now() < saved.lockedUntil) {
    const minutes = Math.ceil((saved.lockedUntil - Date.now()) / 60_000);
    return {
      ok: false,
      error: `Too many tries. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} or ask your teacher for help.`,
    };
  }

  const correct = (await hashPin(pin, saved.salt)) === saved.pinHash;
  const wrongPins = correct ? 0 : saved.wrongPins + 1;
  const locked = wrongPins >= MAX_WRONG_PINS;
  writeAll({
    ...readAll(),
    [studentId]: {
      ...saved,
      wrongPins: locked ? 0 : wrongPins,
      lockedUntil: locked ? Date.now() + LOCK_MINUTES * 60_000 : 0,
    },
  });
  if (!correct) {
    return {
      ok: false,
      error: 'Oops! That PIN did not match. Try again or ask your teacher for help.',
    };
  }

  return {
    ok: true,
    session: {
      token: OFFLINE_SESSION_TOKEN,
      role: 'Student',
      userId: saved.profile.id,
      name: saved.profile.name,
      studentProfile: saved.profile,
    },
  };
}
