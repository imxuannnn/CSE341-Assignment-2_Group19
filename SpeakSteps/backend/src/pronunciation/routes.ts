/**
 * Pronunciation Content & Learning Activity Engine — REST routes.
 *
 * Mounted under /api by server.ts:
 *   Teacher: /api/staff/pronunciation/...
 *   Student: /api/student/pronunciation/...
 *
 * Every error response is `{ error: string, fields?: Record<string, string> }`.
 */
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type {
  DifficultyLevel,
  LessonActivity,
  LessonActivityType,
  PronunciationTarget,
  StudentLessonActivity,
  UserRole,
} from '../types.ts';
import { isActivityForClass } from '../shared/classTeachers.ts';
import { checkUpload, MEDIA_LABELS, MEDIA_LIMITS, type MediaKind, type MediaStorage } from './media.ts';
import type {
  ActivityWithTargets,
  LessonActivityRow,
  PronunciationRepository,
  TargetRow,
} from './repository.ts';
import {
  isUuid,
  LIMITS,
  parseActivityCreate,
  parseActivityUpdate,
  parseTargetCreate,
  parseTargetOrder,
  parseTargetUpdate,
  type FieldErrors,
} from './validation.ts';

export interface AuthInfo {
  sub: string;
  role: UserRole;
  name: string;
}

export interface PronunciationRouterDeps {
  repo: PronunciationRepository;
  /** null = no storage configured; uploads answer 503. */
  storage: MediaStorage | null;
  /** The app's existing auth middleware; must set `req.auth` ({ sub, role, name }). */
  requireAuth: (roles: UserRole[]) => RequestHandler;
  logActivity?: (account: string, action: string) => Promise<void>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message);
  }
}

const notFound = (what: 'Activity' | 'Target') => new HttpError(404, `${what} not found.`);
const invalid = (fields: FieldErrors) =>
  new HttpError(400, 'Please check the highlighted fields.', fields);

type Handler = (req: Request, res: Response) => Promise<void>;

/** Express 4 does not catch async errors; route them to the error handler. */
const handle =
  (fn: Handler): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

function authOf(req: Request): AuthInfo {
  const auth = (req as Request & { auth?: AuthInfo }).auth;
  if (!auth) throw new HttpError(401, 'Authentication required.');
  return auth;
}

// --- DTOs ---

export function toTargetDto(t: TargetRow): PronunciationTarget {
  return {
    id: t.id,
    lessonActivityId: t.lessonActivityId,
    targetText: t.targetText,
    phonemes: t.phonemes,
    articulationGuidance: t.articulationGuidance,
    articulationImageUrl: t.articulationImageUrl,
    referenceVideoUrl: t.referenceVideoUrl,
    referenceVideoLink: t.referenceVideoLink,
    orderIndex: t.orderIndex,
  };
}

function toTeacherActivityDto(a: LessonActivityRow, targets: TargetRow[], withTargets: boolean): LessonActivity {
  const withApproval = a as LessonActivityRow & { approvedBy?: string | null; approvedAt?: Date | null };
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    activityType: a.activityType as LessonActivityType,
    difficultyLevel: a.difficultyLevel as DifficultyLevel,
    isPublished: a.isPublished,
    publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
    approvedBy: withApproval.approvedBy ?? null,
    approvedAt: withApproval.approvedAt ? withApproval.approvedAt.toISOString() : null,
    classIds: a.classIds,
    createdBy: a.createdBy,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    targetCount: targets.length,
    ...(withTargets ? { targets: targets.map(toTargetDto) } : {}),
  };
}

function toStudentActivityDto(a: ActivityWithTargets, withTargets: boolean): StudentLessonActivity {
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    activityType: a.activityType as LessonActivityType,
    difficultyLevel: a.difficultyLevel as DifficultyLevel,
    updatedAt: a.updatedAt.toISOString(),
    targetCount: a.targets.length,
    ...(withTargets ? { targets: a.targets.map(toTargetDto) } : {}),
  };
}

/** Reasons an activity cannot be published yet ([] = ready). */
export function publishProblems(targets: TargetRow[]): string[] {
  return targets.length === 0 ? ['Add at least one target word before publishing.'] : [];
}

// --- Router ---

export function createPronunciationRouter(deps: PronunciationRouterDeps): express.Router {
  const { repo, storage } = deps;
  const router = express.Router();

  const log = (account: string, action: string) => {
    void deps.logActivity?.(account, action).catch((err) => {
      console.error('Pronunciation activity log error:', err);
    });
  };

  const removeMedia = (objectPath: string) => {
    if (!objectPath || !storage) return;
    void storage.remove(objectPath).catch((err) => {
      console.error(`Could not remove media "${objectPath}":`, err);
    });
  };

  /** Loads an activity owned by the signed-in teacher; 404 otherwise (no existence leak). */
  async function ownedActivity(req: Request, id: string): Promise<ActivityWithTargets> {
    if (!isUuid(id)) throw notFound('Activity');
    const activity = await repo.findActivity(id);
    if (!activity || activity.createdBy !== authOf(req).sub) throw notFound('Activity');
    return activity;
  }

  async function ownedTarget(req: Request, id: string): Promise<TargetRow> {
    if (!isUuid(id)) throw notFound('Target');
    const target = await repo.findTarget(id);
    if (!target) throw notFound('Target');
    const activity = await repo.findActivity(target.lessonActivityId);
    if (!activity || activity.createdBy !== authOf(req).sub) throw notFound('Target');
    return target;
  }

  async function assertTeacherClasses(teacherId: string, classIds: string[] | undefined) {
    if (!classIds || classIds.length === 0) return;
    const allowed = new Set(await repo.listTeacherClassIds(teacherId));
    const foreign = classIds.filter((id) => !allowed.has(id));
    if (foreign.length > 0) {
      throw invalid({ classIds: 'You can only assign activities to your own classes.' });
    }
  }

  async function detail(id: string): Promise<LessonActivity> {
    const fresh = await repo.findActivity(id);
    if (!fresh) throw notFound('Activity');
    return toTeacherActivityDto(fresh, fresh.targets, true);
  }

  // ===== Teacher =====
  const teacher = express.Router();
  teacher.use(deps.requireAuth(['Teacher']));

  teacher.get(
    '/activities',
    handle(async (req, res) => {
      const rows = await repo.listActivitiesByCreator(authOf(req).sub);
      res.json({ activities: rows.map((a) => toTeacherActivityDto(a, a.targets, false)) });
    }),
  );

  teacher.post(
    '/activities',
    handle(async (req, res) => {
      const auth = authOf(req);
      const parsed = parseActivityCreate(req.body);
      if (parsed.ok === false) throw invalid(parsed.fields);
      await assertTeacherClasses(auth.sub, parsed.value.classIds);
      const created = await repo.createActivity({ ...parsed.value, createdBy: auth.sub });
      log(auth.name, `Created pronunciation lesson "${created.title}"`);
      res.status(201).json({ activity: toTeacherActivityDto(created, [], true) });
    }),
  );

  teacher.get(
    '/activities/:id',
    handle(async (req, res) => {
      const activity = await ownedActivity(req, String(req.params.id));
      res.json({ activity: toTeacherActivityDto(activity, activity.targets, true) });
    }),
  );

  teacher.patch(
    '/activities/:id',
    handle(async (req, res) => {
      const auth = authOf(req);
      const activity = await ownedActivity(req, String(req.params.id));
      const parsed = parseActivityUpdate(req.body);
      if (parsed.ok === false) throw invalid(parsed.fields);
      await assertTeacherClasses(auth.sub, parsed.value.classIds);
      // Editing an approved lesson resets approval so an Administrator re-reviews changes.
      await repo.updateActivity(activity.id, {
        ...parsed.value,
        approvedBy: null,
        approvedAt: null,
      });
      res.json({ activity: await detail(activity.id) });
    }),
  );

  teacher.delete(
    '/activities/:id',
    handle(async (req, res) => {
      const auth = authOf(req);
      const activity = await ownedActivity(req, String(req.params.id));
      await repo.deleteActivity(activity.id); // targets cascade
      for (const t of activity.targets) {
        removeMedia(t.articulationImagePath);
        removeMedia(t.referenceVideoPath);
      }
      log(auth.name, `Deleted pronunciation lesson "${activity.title}"`);
      res.json({ ok: true });
    }),
  );

  teacher.post(
    '/activities/:id/publish',
    handle(async (req, res) => {
      const auth = authOf(req);
      const activity = await ownedActivity(req, String(req.params.id));
      const problems = publishProblems(activity.targets);
      if (problems.length > 0) {
        throw new HttpError(422, problems.join(' '), { publish: problems.join(' ') });
      }
      if (!activity.isPublished) {
        await repo.updateActivity(activity.id, { isPublished: true, publishedAt: new Date() });
        log(auth.name, `Published pronunciation lesson "${activity.title}"`);
      }
      res.json({ activity: await detail(activity.id) });
    }),
  );

  teacher.post(
    '/activities/:id/unpublish',
    handle(async (req, res) => {
      const auth = authOf(req);
      const activity = await ownedActivity(req, String(req.params.id));
      if (activity.isPublished) {
        await repo.updateActivity(activity.id, { isPublished: false, publishedAt: null });
        log(auth.name, `Unpublished pronunciation lesson "${activity.title}"`);
      }
      res.json({ activity: await detail(activity.id) });
    }),
  );

  teacher.post(
    '/activities/:id/targets',
    handle(async (req, res) => {
      const activity = await ownedActivity(req, String(req.params.id));
      if (activity.targets.length >= LIMITS.targetsPerActivity) {
        throw new HttpError(409, `An activity can have at most ${LIMITS.targetsPerActivity} targets.`);
      }
      const parsed = parseTargetCreate(req.body);
      if (parsed.ok === false) throw invalid(parsed.fields);
      const nextIndex = activity.targets.reduce((max, t) => Math.max(max, t.orderIndex + 1), 0);
      const target = await repo.createTarget({
        ...parsed.value,
        lessonActivityId: activity.id,
        orderIndex: nextIndex,
      });
      await repo.touchActivity(activity.id);
      res.status(201).json({ target: toTargetDto(target) });
    }),
  );

  teacher.put(
    '/activities/:id/targets/order',
    handle(async (req, res) => {
      const activity = await ownedActivity(req, String(req.params.id));
      const parsed = parseTargetOrder(req.body);
      if (parsed.ok === false) throw invalid(parsed.fields);
      const current = new Set(activity.targets.map((t) => t.id));
      if (parsed.value.length !== current.size || parsed.value.some((id) => !current.has(id))) {
        throw invalid({ targetIds: "targetIds must list every one of this activity's targets exactly once." });
      }
      await repo.reorderTargets(activity.id, parsed.value);
      await repo.touchActivity(activity.id);
      res.json({ activity: await detail(activity.id) });
    }),
  );

  teacher.patch(
    '/targets/:targetId',
    handle(async (req, res) => {
      const target = await ownedTarget(req, String(req.params.targetId));
      const parsed = parseTargetUpdate(req.body);
      if (parsed.ok === false) throw invalid(parsed.fields);
      const updated = await repo.updateTarget(target.id, parsed.value);
      await repo.touchActivity(target.lessonActivityId);
      res.json({ target: toTargetDto(updated) });
    }),
  );

  teacher.delete(
    '/targets/:targetId',
    handle(async (req, res) => {
      const target = await ownedTarget(req, String(req.params.targetId));
      await repo.deleteTarget(target.id);
      await repo.touchActivity(target.lessonActivityId);
      removeMedia(target.articulationImagePath);
      removeMedia(target.referenceVideoPath);
      res.json({ ok: true });
    }),
  );

  /** Raw-body parser with a per-kind size limit and a JSON error on overflow. */
  const rawBody =
    (kind: MediaKind): RequestHandler =>
    (req, res, next) => {
      express.raw({ type: () => true, limit: MEDIA_LIMITS[kind] })(req, res, (err?: unknown) => {
        if (err) {
          const e = err as { type?: string; status?: number };
          if (e.type === 'entity.too.large') {
            next(
              new HttpError(
                413,
                `${MEDIA_LABELS[kind]} files must be ${MEDIA_LIMITS[kind] / (1024 * 1024)} MB or smaller.`,
              ),
            );
            return;
          }
          next(new HttpError(e.status && e.status < 500 ? e.status : 400, 'Could not read the uploaded file.'));
          return;
        }
        next();
      });
    };

  const mediaFields = {
    image: { url: 'articulationImageUrl', path: 'articulationImagePath' },
    video: { url: 'referenceVideoUrl', path: 'referenceVideoPath' },
  } as const;

  /** Checks ownership and storage before the upload body is buffered. */
  const loadUploadTarget: RequestHandler = (req, _res, next) => {
    ownedTarget(req, String(req.params.targetId))
      .then((target) => {
        if (!storage) {
          throw new HttpError(
            503,
            'Media storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
          );
        }
        (req as Request & { target?: TargetRow }).target = target;
        next();
      })
      .catch(next);
  };

  for (const kind of ['image', 'video'] as const) {
    const fields = mediaFields[kind];

    teacher.put(
      `/targets/:targetId/${kind}`,
      loadUploadTarget,
      rawBody(kind),
      handle(async (req, res) => {
        const target = (req as Request & { target?: TargetRow }).target!;
        const check = checkUpload(kind, req.headers['content-type'], req.body);
        if (check.ok === false) throw new HttpError(check.status, check.error);

        const objectPath = `lessons/${target.lessonActivityId}/${target.id}/${kind}-${crypto
          .randomUUID()
          .slice(0, 12)}.${check.ext}`;
        const stored = await storage!.put(objectPath, req.body as Buffer, check.contentType);
        const updated = await repo.updateTarget(target.id, {
          [fields.url]: stored.url,
          [fields.path]: stored.path,
        });
        await repo.touchActivity(target.lessonActivityId);
        removeMedia(target[fields.path]); // replaced file
        res.json({ target: toTargetDto(updated) });
      }),
    );

    teacher.delete(
      `/targets/:targetId/${kind}`,
      handle(async (req, res) => {
        const target = await ownedTarget(req, String(req.params.targetId));
        const updated = await repo.updateTarget(target.id, { [fields.url]: '', [fields.path]: '' });
        await repo.touchActivity(target.lessonActivityId);
        removeMedia(target[fields.path]);
        res.json({ target: toTargetDto(updated) });
      }),
    );
  }

  router.use('/staff/pronunciation', teacher);

  // ===== Administrator Content Approval (Administrator.approveContent) =====
  const admin = express.Router();
  admin.use(deps.requireAuth(['Administrator']));

  admin.get(
    '/activities',
    handle(async (_req, res) => {
      const rows = repo.listAllActivities ? await repo.listAllActivities() : [];
      res.json({ activities: rows.map((a) => toTeacherActivityDto(a, a.targets, true)) });
    }),
  );

  admin.post(
    '/activities/:id/approve',
    handle(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) throw notFound('Activity');
      const activity = await repo.findActivity(id);
      if (!activity) throw notFound('Activity');
      const problems = publishProblems(activity.targets);
      if (problems.length > 0) {
        throw new HttpError(422, 'Add at least one target word before approving.');
      }
      const auth = authOf(req);
      await repo.updateActivity(activity.id, { approvedBy: auth.sub, approvedAt: new Date() });
      log(auth.name, `Approved pronunciation lesson "${activity.title}"`);
      res.json({ activity: await detail(activity.id) });
    }),
  );

  admin.post(
    '/activities/:id/unapprove',
    handle(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) throw notFound('Activity');
      const activity = await repo.findActivity(id);
      if (!activity) throw notFound('Activity');
      const auth = authOf(req);
      await repo.updateActivity(activity.id, { approvedBy: null, approvedAt: null });
      log(auth.name, `Revoked approval for pronunciation lesson "${activity.title}"`);
      res.json({ activity: await detail(activity.id) });
    }),
  );

  router.use('/admin/pronunciation', admin);

  // ===== Student =====
  const student = express.Router();
  student.use(deps.requireAuth(['Student']));

  async function visibleActivities(req: Request): Promise<ActivityWithTargets[]> {
    const studentId = authOf(req).sub;
    const classId = await repo.findStudentClassId(studentId);
    if (classId === null) throw new HttpError(403, 'Student profile not found.');
    const teacherIds = await repo.listClassTeacherIds(classId);
    if (teacherIds.length === 0) return [];
    const rows = await repo.listPublishedForClass(classId, teacherIds);

    if (repo.listAssignedActivityIdsForStudent) {
      const assignedIds = new Set(await repo.listAssignedActivityIdsForStudent(studentId, classId));
      if (assignedIds.size === 0) return [];
      return rows.filter(
        (a) =>
          a.isPublished &&
          Boolean(a.approvedAt) &&
          assignedIds.has(a.id) &&
          isActivityForClass(a, classId, teacherIds),
      );
    }

    return rows.filter(
      (a) => a.isPublished && Boolean(a.approvedAt) && isActivityForClass(a, classId, teacherIds),
    );
  }

  student.get(
    '/activities',
    handle(async (req, res) => {
      const rows = (await visibleActivities(req)).filter((a) => a.targets.length > 0);
      res.json({ activities: rows.map((a) => toStudentActivityDto(a, false)) });
    }),
  );

  student.get(
    '/activities/:id',
    handle(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) throw notFound('Activity');
      const match = (await visibleActivities(req)).find((a) => a.id === id);
      if (!match || match.targets.length === 0) throw notFound('Activity');
      res.json({ activity: toStudentActivityDto(match, true) });
    }),
  );

  router.use('/student/pronunciation', student);

  // Error handler scoped to this module's routes.
  router.use(
    ['/staff/pronunciation', '/admin/pronunciation', '/student/pronunciation'],
    // Express identifies error handlers by arity, so `_next` must stay.
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof HttpError) {
        res.status(err.status).json(err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
        return;
      }
      console.error('Pronunciation module error:', err);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    },
  );

  return router;
}
