/**
 * Small HTTP helpers shared by the M3 routers (lesson / rewards / accessibility).
 * Error responses follow the existing `{ error: string, fields?: Record<string,string> }` shape.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { UserRole } from '../types.ts';

export interface AuthInfo {
  sub: string;
  role: UserRole;
  name: string;
}

export type FieldErrors = Record<string, string>;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message);
  }
}

export const invalid = (fields: FieldErrors) =>
  new HttpError(400, 'Please check the highlighted fields.', fields);

export const forbidden = () =>
  new HttpError(403, 'You do not have permission to perform this action.');

type Handler = (req: Request, res: Response) => Promise<void>;

/** Express 4 does not catch async errors; route them to the error handler. */
export const handle =
  (fn: Handler): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

export function authOf(req: Request): AuthInfo {
  const auth = (req as Request & { auth?: AuthInfo }).auth;
  if (!auth) throw new HttpError(401, 'Authentication required.');
  return auth;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) });
    return;
  }
  if (res.headersSent) {
    next(err);
    return;
  }
  console.error('M3 route error:', err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
