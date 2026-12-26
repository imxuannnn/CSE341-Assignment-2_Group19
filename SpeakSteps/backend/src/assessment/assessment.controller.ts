import { createReadStream, promises as fs } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Router } from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import type pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { getPgPool, getPrisma } from '../lib/prisma.ts';
import type { UserRole } from '../types.ts';
import {
  AssessmentServiceError,
  createAssessmentService,
  type AssessmentService,
} from './assessment.service.ts';
import type { SupportedAudioMimeType } from './assessment.types.ts';
import {
  cleanEnvValue,
  MAX_AUDIO_BYTES,
  normalizeSupabaseUrl,
  resolveLocalRecording,
} from './recording.service.ts';

interface AuthenticatedAssessmentRequest extends Request {
  auth?: {
    sub: string;
    role: UserRole;
    name: string;
    exp: number;
  };
}

export interface SupabaseRecordingResult {
  buffer?: Buffer;
  mimeType?: string;
  signedUrl?: string;
}

export interface AssessmentRouterDeps {
  service?: AssessmentService;
  getPrisma?: () => PrismaClient;
  getPool?: () => pg.Pool;
  requireAuth: (allowedRoles?: UserRole[]) => RequestHandler;
  resolveLocalRecordingFn?: (attemptId: string) => Promise<{
    filePath: string;
    mimeType: SupportedAudioMimeType;
  } | null>;
  fetchSupabaseRecordingFn?: (params: {
    bucket: string;
    objectKey: string;
    redirectOnly: boolean;
  }) => Promise<SupabaseRecordingResult | null>;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_BYTES,
  },
});

function handleAudioUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('audio')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      const isTooLarge = err.code === 'LIMIT_FILE_SIZE';
      const childMessage = isTooLarge
        ? "That recording is a little too long. Let's keep our recording short and sweet!"
        : "Something went wrong sending your voice recording. Let's try recording again!";
      res.status(400).json({
        error: isTooLarge
          ? 'The audio recording exceeds the maximum allowed size of 10MB.'
          : `Audio upload error: ${err.message}`,
        code: isTooLarge ? 'AUDIO_TOO_LARGE' : err.code,
        childMessage,
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Invalid multipart audio upload.';
    res.status(400).json({
      error: message,
      code: 'UPLOAD_ERROR',
      childMessage: "Something went wrong sending your voice recording. Let's try recording again!",
    });
  });
}

let cachedControllerSupabase: SupabaseClient | null = null;
let cachedControllerSupabaseKey = '';

function getSupabaseClientFromEnv(): SupabaseClient | null {
  const rawUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const key = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!rawUrl || !key) return null;

  let url: string;
  try {
    url = normalizeSupabaseUrl(rawUrl).url;
  } catch {
    return null;
  }

  const cacheKey = `${url}|${key}`;
  if (cachedControllerSupabase && cachedControllerSupabaseKey === cacheKey) {
    return cachedControllerSupabase;
  }
  cachedControllerSupabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedControllerSupabaseKey = cacheKey;
  return cachedControllerSupabase;
}

async function defaultFetchSupabaseRecording(params: {
  bucket: string;
  objectKey: string;
  redirectOnly: boolean;
}): Promise<SupabaseRecordingResult | null> {
  const client = getSupabaseClientFromEnv();
  if (!client) return null;

  if (params.redirectOnly) {
    const { data, error } = await client.storage
      .from(params.bucket)
      .createSignedUrl(params.objectKey, 3600);
    if (error || !data?.signedUrl) return null;
    return { signedUrl: data.signedUrl };
  }

  const { data: blob, error } = await client.storage
    .from(params.bucket)
    .download(params.objectKey);
  if (error || !blob) {
    return null;
  }

  const arrayBuf = await blob.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    mimeType: blob.type || undefined,
  };
}

function parseSupabaseRecordingRef(
  recordingRef: string | null | undefined,
): { bucket: string; objectKey: string } | null {
  if (!recordingRef || !recordingRef.startsWith('supabase://')) {
    return null;
  }
  const rest = recordingRef.slice('supabase://'.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0 || slashIdx >= rest.length - 1) {
    return null;
  }
  return {
    bucket: rest.slice(0, slashIdx),
    objectKey: rest.slice(slashIdx + 1),
  };
}

function sendServiceError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof AssessmentServiceError) {
    res.status(err.statusCode).json({
      error: err.childMessage || err.message,
      message: err.message,
      childMessage: err.childMessage,
      code: err.code,
      recoverable: err.recoverable,
      ...(err.attempt ? { attempt: err.attempt } : {}),
      ...(err.feedback ? { feedback: err.feedback } : {}),
    });
    return;
  }

  console.error(fallbackMessage, err);
  res.status(500).json({
    error: fallbackMessage,
    code: 'INTERNAL_ERROR',
    recoverable: true,
  });
}

export function createAssessmentRouter(deps: AssessmentRouterDeps): Router {
  const router = Router();
  const service =
    deps.service ??
    createAssessmentService({
      getPrismaFn: deps.getPrisma ?? getPrisma,
      getPoolFn: deps.getPool ?? getPgPool,
    });
  const resolveLocalFn = deps.resolveLocalRecordingFn ?? resolveLocalRecording;
  const fetchSupabaseFn = deps.fetchSupabaseRecordingFn ?? defaultFetchSupabaseRecording;

  const studentOnly = deps.requireAuth(['Student']);
  const anyAuthenticatedRole = deps.requireAuth(['Student', 'Teacher', 'Administrator']);

  // POST /api/assessments/attempts
  router.post(
    '/attempts',
    studentOnly,
    handleAudioUpload,
    async (req: AuthenticatedAssessmentRequest, res: Response) => {
      try {
        const auth = req.auth!;
        const activityId =
          typeof req.body?.activityId === 'string' ? req.body.activityId.trim() : '';
        const clientAttemptId =
          typeof req.body?.clientAttemptId === 'string' && req.body.clientAttemptId.trim()
            ? req.body.clientAttemptId.trim()
            : undefined;
        const recordedAt =
          typeof req.body?.recordedAt === 'string' && req.body.recordedAt.trim()
            ? req.body.recordedAt.trim()
            : undefined;
        const durationRaw =
          req.body?.durationMs !== undefined && req.body?.durationMs !== ''
            ? Number(req.body.durationMs)
            : undefined;
        const durationMs =
          typeof durationRaw === 'number' && Number.isFinite(durationRaw) && durationRaw > 0
            ? Math.round(durationRaw)
            : undefined;
        const locale =
          typeof req.body?.locale === 'string' && req.body.locale.trim()
            ? req.body.locale.trim()
            : 'en-US';
        const targetText =
          typeof req.body?.targetText === 'string' && req.body.targetText.trim()
            ? req.body.targetText.trim()
            : undefined;
        const targetPhoneme =
          typeof req.body?.targetPhoneme === 'string' && req.body.targetPhoneme.trim()
            ? req.body.targetPhoneme.trim()
            : undefined;

        const result = await service.submitAttempt({
          studentId: auth.sub,
          activityId,
          audioBuffer: req.file?.buffer ?? null,
          mimeType: req.file?.mimetype ?? null,
          clientAttemptId,
          recordedAt,
          durationMs,
          locale,
          targetText,
          targetPhoneme,
        });

        res.status(result.idempotentReplay ? 200 : 201).json(result);
      } catch (err) {
        sendServiceError(res, err, 'Unable to process pronunciation assessment right now.');
      }
    },
  );

  // GET /api/assessments/history
  router.get(
    '/history',
    studentOnly,
    async (req: AuthenticatedAssessmentRequest, res: Response) => {
      try {
        const auth = req.auth!;
        const activityId =
          typeof req.query.activityId === 'string' && req.query.activityId.trim()
            ? req.query.activityId.trim()
            : undefined;
        const limitRaw =
          req.query.limit !== undefined ? Number(req.query.limit) : undefined;
        const limit =
          typeof limitRaw === 'number' && Number.isFinite(limitRaw) && limitRaw >= 1
            ? Math.min(200, Math.trunc(limitRaw))
            : undefined;

        const attempts = await service.listStudentHistory(auth.sub, {
          ...(activityId ? { activityId } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });

        res.json({ attempts });
      } catch (err) {
        sendServiceError(res, err, 'Unable to load assessment history right now.');
      }
    },
  );

  // GET /api/assessments/attempts/:attemptId
  router.get(
    '/attempts/:attemptId',
    anyAuthenticatedRole,
    async (req: AuthenticatedAssessmentRequest, res: Response) => {
      try {
        const auth = req.auth!;
        const attemptId = String(req.params.attemptId ?? '');
        const { dto } = await service.getAuthorizedAttempt(attemptId, {
          userId: auth.sub,
          role: auth.role,
        });

        res.json({ attempt: dto });
      } catch (err) {
        sendServiceError(res, err, 'Unable to load assessment attempt.');
      }
    },
  );

  // GET /api/assessments/recordings/:attemptId
  router.get(
    '/recordings/:attemptId',
    anyAuthenticatedRole,
    async (req: AuthenticatedAssessmentRequest, res: Response) => {
      try {
        const auth = req.auth!;
        const attemptId = String(req.params.attemptId ?? '');
        const { record } = await service.getAuthorizedAttempt(attemptId, {
          userId: auth.sub,
          role: auth.role,
        });

        const redirectRequested = req.query.redirect === 'true';
        const supabaseRef = parseSupabaseRecordingRef(record.recordingRef);

        if (supabaseRef) {
          const supaResult = await fetchSupabaseFn({
            bucket: supabaseRef.bucket,
            objectKey: supabaseRef.objectKey,
            redirectOnly: redirectRequested,
          });

          if (redirectRequested && supaResult?.signedUrl) {
            res.redirect(302, supaResult.signedUrl);
            return;
          }

          if (supaResult?.buffer) {
            const contentType =
              record.audioMimeType || supaResult.mimeType || 'audio/wav';
            res.setHeader('Content-Type', contentType);
            res.setHeader('Content-Length', String(supaResult.buffer.length));
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Cache-Control', 'private, max-age=300');
            res.status(200).send(supaResult.buffer);
            return;
          }
        }

        const local = await resolveLocalFn(record.id);
        if (!local) {
          res.status(404).json({
            error: 'Audio recording file not found.',
            code: 'RECORDING_NOT_FOUND',
          });
          return;
        }

        const stat = await fs.stat(local.filePath);
        const contentType = record.audioMimeType || local.mimeType;

        res.setHeader('Content-Type', contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=300');

        const rangeHeader = req.headers.range;
        if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
          const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-');
          const start = Number.parseInt(startStr || '0', 10);
          const end = endStr ? Number.parseInt(endStr, 10) : stat.size - 1;
          if (
            Number.isFinite(start) &&
            Number.isFinite(end) &&
            start >= 0 &&
            end < stat.size &&
            start <= end
          ) {
            const chunkSize = end - start + 1;
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', String(chunkSize));
            const stream = createReadStream(local.filePath, { start, end });
            stream.on('error', () => {
              if (!res.headersSent) {
                res.status(500).end();
              } else {
                res.destroy();
              }
            });
            stream.pipe(res);
            return;
          }
        }

        res.setHeader('Content-Length', String(stat.size));
        const stream = createReadStream(local.filePath);
        stream.on('error', () => {
          if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to stream audio recording.' });
          } else {
            res.destroy();
          }
        });
        stream.pipe(res);
      } catch (err) {
        sendServiceError(res, err, 'Unable to stream assessment recording.');
      }
    },
  );

  return router;
}
