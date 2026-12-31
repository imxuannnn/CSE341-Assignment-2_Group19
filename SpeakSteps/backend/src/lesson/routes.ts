/**
 * Lesson planning REST routes (M3). Mounted under /api by server.ts.
 *
 *   Teacher / Admin  /api/staff/lesson-plans ...
 *   Student          /api/student/lesson-plans
 *
 * Teachers only see/edit their own plans, fill them with their own activities, and only assign
 * to their own students/classes. Students only receive plans from teachers of their class.
 * Activity lookups go exclusively through the injected ActivityCatalog.
 */
import express from 'express';
import type { Request, RequestHandler } from 'express';
import type { LessonPlanStatus, UserRole } from '../types.ts';
import {
  authOf,
  errorHandler,
  handle,
  HttpError,
  invalid,
  isUuid,
  type AuthInfo,
} from '../shared/http.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import type { ActivityCatalog, ActivitySummary } from './activityCatalog.ts';
import type { AssignmentRow, LessonRepository, PlanRow } from './repository.ts';
import { parseAssignment, parsePlan } from './validation.ts';

export interface LessonRouterDeps {
  repo: LessonRepository;
  catalog: ActivityCatalog;
  scope: StudentScope;
  requireAuth: (roles: UserRole[]) => RequestHandler;
  logActivity?: (account: string, action: string) => Promise<void>;
}

export interface LessonPlanDto {
  id: string;
  title: string;
  description: string;
  goals: string;
  activityIds: string[];
  startDate: string | null;
  endDate: string | null;
  status: LessonPlanStatus;
  activities?: ActivitySummary[];
  assignments?: Array<{
    id: string;
    planId: string;
    targetType: 'student' | 'class';
    studentId: string | null;
    classId: string | null;
    targetName: string;
    dueDate: string | null;
    status: string;
    createdAt: string;
  }>;
  assignmentCount?: number;
  createdAt: string;
  updatedAt: string;
}

const planDto = (p: PlanRow, extra: Partial<LessonPlanDto> = {}): LessonPlanDto => ({
  id: p.id,
  title: p.title,
  description: p.description,
  goals: p.goals,
  activityIds: p.activityIds,
  startDate: p.startDate ? p.startDate.toISOString() : null,
  endDate: p.endDate ? p.endDate.toISOString() : null,
  status: p.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
  ...extra,
});

export function createLessonRouter(deps: LessonRouterDeps) {
  const { repo, catalog, scope } = deps;
  const router = express.Router();
  const notFound = () => new HttpError(404, 'Lesson plan not found.');
  const log = (auth: AuthInfo, action: string) => void deps.logActivity?.(auth.name, action);

  /** Teachers only reach their own plans; admins reach all. 404 otherwise (no existence leak). */
  async function accessiblePlan(req: Request, id: string): Promise<PlanRow> {
    if (!isUuid(id)) throw notFound();
    const plan = await repo.findPlan(id);
    const auth = authOf(req);
    if (!plan || (auth.role === 'Teacher' && plan.createdBy !== auth.sub)) throw notFound();
    return plan;
  }

  /** Whose activities a staff member may use: teachers their own, admins anyone's. */
  const authorsFor = (auth: AuthInfo) => (auth.role === 'Teacher' ? [auth.sub] : undefined);

  /** Plan plus its usable activities; ids the caller may not use are left out so re-saving works. */
  async function planWithActivities(auth: AuthInfo, plan: PlanRow, extra: Partial<LessonPlanDto> = {}) {
    const activities = await catalog.resolve(plan.activityIds, authorsFor(auth));
    return planDto(plan, { activityIds: activities.map((a) => a.id), activities, ...extra });
  }

  async function assertKnownActivities(auth: AuthInfo, ids: string[]) {
    if (ids.length === 0) return;
    const known = new Set((await catalog.resolve(ids, authorsFor(auth))).map((a) => a.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw invalid({ activityIds: 'One or more selected activities no longer exist.' });
    }
  }

  async function assignmentDto(a: AssignmentRow) {
    const student = a.studentId ? await scope.findStudent(a.studentId) : null;
    const cls = a.classId ? await scope.findClass(a.classId) : null;
    return {
      id: a.id,
      planId: a.planId,
      targetType: a.studentId ? ('student' as const) : ('class' as const),
      studentId: a.studentId,
      classId: a.classId,
      targetName: student?.name ?? cls?.name ?? 'Removed',
      dueDate: a.dueDate ? a.dueDate.toISOString() : null,
      status: a.status,
      createdAt: a.createdAt.toISOString(),
    };
  }

  // ---------------- Staff ----------------
  const staff = express.Router();
  staff.use(deps.requireAuth(['Teacher', 'Administrator']));

  staff.get(
    '/activities',
    handle(async (req, res) => {
      const auth = authOf(req);
      res.json({ activities: await catalog.listForTeacher(auth.role === 'Teacher' ? auth.sub : undefined) });
    }),
  );

  staff.get(
    '/',
    handle(async (req, res) => {
      const auth = authOf(req);
      const plans = await repo.listPlans(auth.role === 'Teacher' ? auth.sub : undefined);
      const enriched = await Promise.all(
        plans.map(async (p) => {
          const rows = await repo.listAssignments(p.id);
          const assignments = await Promise.all(rows.map(assignmentDto));
          return planWithActivities(auth, p, {
            assignmentCount: assignments.length,
            assignments,
          });
        }),
      );
      res.json({ plans: enriched });
    }),
  );

  staff.post(
    '/',
    handle(async (req, res) => {
      const auth = authOf(req);
      const input = parsePlan(req.body) as Required<ReturnType<typeof parsePlan>>;
      await assertKnownActivities(auth, input.activityIds);
      const plan = await repo.createPlan({ ...input, createdBy: auth.sub });
      log(auth, `Created lesson plan "${plan.title}"`);
      res.status(201).json({ plan: await planWithActivities(auth, plan, { assignmentCount: 0 }) });
    }),
  );

  staff.get(
    '/:id',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      const assignments = await repo.listAssignments(plan.id);
      res.json({
        plan: await planWithActivities(authOf(req), plan, {
          assignmentCount: assignments.length,
        }),
        assignments: await Promise.all(assignments.map(assignmentDto)),
      });
    }),
  );

  const update = handle(async (req, res) => {
    const plan = await accessiblePlan(req, req.params.id);
    const patch = parsePlan(req.body, true);
    const effectiveStart = patch.startDate !== undefined ? patch.startDate : (plan.startDate ?? null);
    const effectiveEnd = patch.endDate !== undefined ? patch.endDate : (plan.endDate ?? null);
    if (effectiveStart && effectiveEnd && effectiveEnd.getTime() < effectiveStart.getTime()) {
      throw invalid({ endDate: 'End date must be on or after the start date.' });
    }
    if (patch.activityIds) await assertKnownActivities(authOf(req), patch.activityIds);
    const saved = await repo.updatePlan(plan.id, patch);
    log(authOf(req), `Updated lesson plan "${saved.title}"`);
    res.json({ plan: await planWithActivities(authOf(req), saved) });
  });
  staff.put('/:id', update);
  staff.patch('/:id', update);

  staff.post(
    '/:id/publish',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      const saved = await repo.updatePlan(plan.id, { status: 'PUBLISHED' });
      log(authOf(req), `Published lesson plan "${saved.title}"`);
      res.json({ plan: await planWithActivities(authOf(req), saved) });
    }),
  );

  staff.post(
    '/:id/unpublish',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      const saved = await repo.updatePlan(plan.id, { status: 'DRAFT' });
      log(authOf(req), `Moved lesson plan "${saved.title}" to draft`);
      res.json({ plan: await planWithActivities(authOf(req), saved) });
    }),
  );

  staff.delete(
    '/:id',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      await repo.deletePlan(plan.id); // assignments cascade
      log(authOf(req), `Deleted lesson plan "${plan.title}"`);
      res.status(204).end();
    }),
  );

  staff.get(
    '/:id/assignments',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      const rows = await repo.listAssignments(plan.id);
      res.json({ assignments: await Promise.all(rows.map(assignmentDto)) });
    }),
  );

  staff.post(
    '/:id/assignments',
    handle(async (req, res) => {
      const auth = authOf(req);
      const plan = await accessiblePlan(req, req.params.id);
      const input = parseAssignment(req.body);

      if (input.studentId) {
        if (!(await scope.isOwnStudent(auth, input.studentId))) {
          throw invalid({ studentId: 'You can only assign plans to your own students.' });
        }
      } else if (!(await scope.canManageClass(auth, input.classId!))) {
        throw invalid({ classId: 'You can only assign plans to your own classes.' });
      }
      if (await repo.findExistingAssignment(plan.id, input)) {
        throw new HttpError(409, 'This plan is already assigned to that student or class.');
      }
      const created = await repo.createAssignment({
        planId: plan.id,
        studentId: input.studentId,
        classId: input.classId,
        assignedBy: auth.sub,
        dueDate: input.dueDate,
      });
      log(auth, `Assigned lesson plan "${plan.title}"`);
      res.status(201).json({ assignment: await assignmentDto(created) });
    }),
  );

  staff.delete(
    '/:id/assignments/:assignmentId',
    handle(async (req, res) => {
      const plan = await accessiblePlan(req, req.params.id);
      const a = isUuid(req.params.assignmentId) ? await repo.findAssignment(req.params.assignmentId) : null;
      if (!a || a.planId !== plan.id) throw new HttpError(404, 'Assignment not found.');
      await repo.deleteAssignment(a.id);
      res.status(204).end();
    }),
  );

  router.use('/staff/lesson-plans', staff);

  // ---------------- Student ----------------
  const student = express.Router();
  student.use(deps.requireAuth(['Student']));

  student.get(
    '/',
    handle(async (req, res) => {
      const me = await scope.findStudent(authOf(req).sub);
      if (!me) throw new HttpError(404, 'Student not found.');
      const teacherIds = await scope.classTeacherIds(me.classId);
      const adminIds = scope.adminIds ? await scope.adminIds() : [];
      const allowedPlanCreators = new Set([...teacherIds, ...adminIds]);
      const rows = (await repo.listAssignmentsForStudent(me.id, me.classId)).filter(
        (row) => allowedPlanCreators.has(row.plan.createdBy) && row.plan.status !== 'DRAFT',
      );

      // One entry per plan; a direct assignment wins over a class one.
      const byPlan = new Map<string, (typeof rows)[number]>();
      for (const row of rows) {
        const prev = byPlan.get(row.planId);
        if (!prev || (row.studentId && !prev.studentId)) byPlan.set(row.planId, row);
      }
      const assigned = await Promise.all(
        [...byPlan.values()].map(async (row) => ({
          assignmentId: row.id,
          assignedVia: row.studentId ? ('student' as const) : ('class' as const),
          dueDate: row.dueDate ? row.dueDate.toISOString() : null,
          status: row.status,
          plan: planDto(row.plan, {
            activities: await catalog.resolve(row.plan.activityIds, teacherIds, {
              studentVisibleOnly: true,
              classId: me.classId,
            }),
          }),
        })),
      );
      res.json({ assignments: assigned });
    }),
  );

  router.use('/student/lesson-plans', student);

  router.use(errorHandler);
  return router;
}
