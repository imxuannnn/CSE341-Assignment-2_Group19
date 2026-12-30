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

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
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
