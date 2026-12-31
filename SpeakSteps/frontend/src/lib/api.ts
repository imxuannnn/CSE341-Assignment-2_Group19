export class ApiHttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fields?: Record<string, string>;
  readonly data?: unknown;

  constructor(
    message: string,
    status: number,
    options?: {
      code?: string;
      fields?: Record<string, string>;
      data?: unknown;
    },
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = options?.code;
    this.fields = options?.fields;
    this.data = options?.data;
  }
}

/** Stands in for a login token when a student signed in without internet (lib/offlineLogin.ts). */
export const OFFLINE_SESSION_TOKEN = 'offline-session';

/**
 * An offline session cannot use the server, even once internet is back. Failing the same way as a
 * lost connection makes every screen use its saved copy and keeps recordings queued.
 */
export function assertOnlineSession(token?: string | null): void {
  if (token === OFFLINE_SESSION_TOKEN) {
    throw new TypeError('Signed in offline. Enter your PIN again to connect.');
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  assertOnlineSession(token);
  const headers = new Headers(options.headers || {});
  if (
    !headers.has('Content-Type') &&
    options.body &&
    !(options.body instanceof FormData)
  ) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string'
        ? data.error
        : `Request failed (${res.status}).`;
    const code = typeof data?.code === 'string' ? data.code : undefined;
    const fields =
      data?.fields && typeof data.fields === 'object'
        ? (data.fields as Record<string, string>)
        : undefined;
    throw new ApiHttpError(message, res.status, { code, fields, data });
  }
  return data as T;
}
