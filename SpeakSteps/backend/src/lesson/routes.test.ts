import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import type { ActivityCatalog, ActivitySummary } from './activityCatalog.ts';
import { MOCK_ACTIVITIES } from './mockActivities.ts';
import type { AssignmentRow, LessonRepository, PlanRow } from './repository.ts';
import { createLessonRouter } from './routes.ts';

const T1 = crypto.randomUUID();
const T2 = crypto.randomUUID();
const S_IN = crypto.randomUUID(); // in class C1 (teacher 1)
const S_OUT = crypto.randomUUID(); // in class C2 (teacher 2)
const C1 = 'class-1';
const C2 = 'class-2';

const plans = new Map<string, PlanRow>();
const assignments = new Map<string, AssignmentRow>();

const repo: LessonRepository = {
  async listPlans(by) { return [...plans.values()].filter((p) => !by || p.createdBy === by); },
  async findPlan(id) { return plans.get(id) ?? null; },
  async createPlan(d) { const now = new Date(); const p = { id: crypto.randomUUID(), createdAt: now, updatedAt: now, ...d }; plans.set(p.id, p); return p; },
  async updatePlan(id, d) { const p = { ...plans.get(id)!, ...d, updatedAt: new Date() }; plans.set(id, p); return p; },
  async deletePlan(id) { plans.delete(id); for (const a of [...assignments.values()]) if (a.planId === id) assignments.delete(a.id); },
  async listAssignments(planId) { return [...assignments.values()].filter((a) => a.planId === planId); },
  async findAssignment(id) { return assignments.get(id) ?? null; },
  async findExistingAssignment(planId, t) {
    return [...assignments.values()].find((a) => a.planId === planId && (t.studentId ? a.studentId === t.studentId : a.classId === t.classId)) ?? null;
  },
  async createAssignment(d) {
    const a: AssignmentRow = { id: crypto.randomUUID(), status: 'ASSIGNED', createdAt: new Date(), studentId: d.studentId ?? null, classId: d.classId ?? null, planId: d.planId, assignedBy: d.assignedBy, dueDate: d.dueDate };
    assignments.set(a.id, a);
    return a;
  },
  async deleteAssignment(id) { assignments.delete(id); },
  async listAssignmentsForStudent(studentId, classId) {
    return [...assignments.values()]
      .filter((a) => a.studentId === studentId || (classId && a.classId === classId))
      .map((a) => ({ ...a, plan: plans.get(a.planId)! }));
  },
};

const T2_ACTIVITY: ActivitySummary = { id: crypto.randomUUID(), title: 'T2 word', description: '', targetWords: ['x'], source: 'm2' };

const catalog: ActivityCatalog = {
  async listForTeacher() { return [...MOCK_ACTIVITIES]; },
  async resolve(ids, authorIds) {
    return [...MOCK_ACTIVITIES, T2_ACTIVITY].filter(
      (m) => ids.includes(m.id) && (m !== T2_ACTIVITY || !authorIds || authorIds.includes(T2)),
    );
  },
};

const teacherClasses: Record<string, string[]> = { [T1]: [C1], [T2]: [C2] };
const studentClass: Record<string, string> = { [S_IN]: C1, [S_OUT]: C2 };
const scope: StudentScope = {
  async findStudent(id) { return id in studentClass ? { id, name: 'Kid', classId: studentClass[id] } : null; },
  async findClass(id) { return id === C1 || id === C2 ? { id, name: id } : null; },
  async classExists(id) { return id === C1 || id === C2; },
  async teacherClassIds(t) { return teacherClasses[t] ?? []; },
  async classTeacherIds(c) { return Object.keys(teacherClasses).filter((t) => teacherClasses[t].includes(c)); },
  isOwnStudent: (a, id) => scope.canAccessStudent(a, id),
  async canAccessStudent(a, id) {
    if (a.role === 'Student') return a.sub === id;
    return (teacherClasses[a.sub] ?? []).includes(studentClass[id]);
  },
  async canManageClass(a, c) { return (teacherClasses[a.sub] ?? []).includes(c); },
};

const requireAuth = (roles: UserRole[]): RequestHandler => (req, res, next) => {
  const who = req.header('x-test-user');
  if (!who) return void res.status(401).json({ error: 'Authentication required.' });
  const [role, sub] = who.split(':');
  if (!roles.includes(role as UserRole)) return void res.status(403).json({ error: 'Forbidden' });
  (req as unknown as { auth: unknown }).auth = { sub, role, name: 'Tester' };
  next();
};

describe('lesson routes', () => {
  let server: ReturnType<express.Express['listen']>;
  let base = '';
  before(() => {
    const app = express();
    app.use(express.json());
    app.use('/api', createLessonRouter({ repo, catalog, scope, requireAuth }));
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });
  after(() => server.close());

  const call = (path: string, user: string | null, method = 'GET', body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const t1 = `Teacher:${T1}`;
  const t2 = `Teacher:${T2}`;

  test('create validates and stores a plan with placeholder activities', async () => {
    assert.equal((await call('/staff/lesson-plans', t1, 'POST', { title: '' })).status, 400);
    assert.equal((await call('/staff/lesson-plans', t1, 'POST', { title: 'X', activityIds: ['nope'] })).status, 400);
    const res = await call('/staff/lesson-plans', t1, 'POST', { title: 'Animals', activityIds: ['mock-cat', 'mock-dog'] });
    assert.equal(res.status, 201);
    const { plan } = (await res.json()) as { plan: { activities: unknown[] } };
    assert.equal(plan.activities.length, 2);
  });

  test('teachers cannot see or edit each other\'s plans', async () => {
    const { plan } = (await (await call('/staff/lesson-plans', t1, 'POST', { title: 'Mine' })).json()) as { plan: { id: string } };
    assert.equal((await call(`/staff/lesson-plans/${plan.id}`, t2)).status, 404);
    assert.equal((await call(`/staff/lesson-plans/${plan.id}`, t2, 'PUT', { title: 'Hacked' })).status, 404);
    assert.equal((await call(`/staff/lesson-plans/${plan.id}`, t2, 'DELETE')).status, 404);
    assert.equal((await call(`/staff/lesson-plans/${plan.id}`, t1, 'PUT', { title: 'Renamed' })).status, 200);
  });

  test("teachers cannot use another teacher's activities, and old ones drop out of the plan", async () => {
    const body = { title: 'Borrowed', activityIds: ['mock-cat', T2_ACTIVITY.id] };
    assert.equal((await call('/staff/lesson-plans', t1, 'POST', body)).status, 400);
    assert.equal((await call('/staff/lesson-plans', t2, 'POST', body)).status, 201);

    const legacy = await repo.createPlan({ ...body, description: '', goals: '', createdBy: T1 });
    const { plan } = (await (await call(`/staff/lesson-plans/${legacy.id}`, t1)).json()) as { plan: { activityIds: string[] } };
    assert.deepEqual(plan.activityIds, ['mock-cat']);
  });

  test("students do not receive plans from a teacher who does not teach them", async () => {
    const stale = await repo.createPlan({ title: 'Old teacher', description: '', goals: '', activityIds: [], createdBy: T1 });
    await repo.createAssignment({ planId: stale.id, studentId: S_OUT, assignedBy: T1, dueDate: null });
    const res = (await (await call('/student/lesson-plans', `Student:${S_OUT}`)).json()) as { assignments: unknown[] };
    assert.equal(res.assignments.length, 0);
  });

  test('assignment is limited to own students/classes and de-duplicated', async () => {
    const { plan } = (await (await call('/staff/lesson-plans', t1, 'POST', { title: 'Assign me', activityIds: ['mock-sun'] })).json()) as { plan: { id: string } };
    const path = `/staff/lesson-plans/${plan.id}/assignments`;
    assert.equal((await call(path, t1, 'POST', { studentId: S_OUT })).status, 400);
    assert.equal((await call(path, t1, 'POST', { classId: C2 })).status, 400);
    assert.equal((await call(path, t1, 'POST', { studentId: S_IN, classId: C1 })).status, 400);
    assert.equal((await call(path, t1, 'POST', { studentId: S_IN })).status, 201);
    assert.equal((await call(path, t1, 'POST', { studentId: S_IN })).status, 409);
  });

  test('student sees only plans assigned to them or their class', async () => {
    const mk = async (title: string) =>
      ((await (await call('/staff/lesson-plans', t1, 'POST', { title, activityIds: ['mock-ball'] })).json()) as { plan: { id: string } }).plan.id;
    const direct = await mk('Direct');
    const viaClass = await mk('ClassPlan');
    await mk('Unassigned');
    await call(`/staff/lesson-plans/${direct}/assignments`, t1, 'POST', { studentId: S_IN });
    await call(`/staff/lesson-plans/${viaClass}/assignments`, t1, 'POST', { classId: C1 });

    const mine = (await (await call('/student/lesson-plans', `Student:${S_IN}`)).json()) as { assignments: { plan: { title: string } }[] };
    const titles = mine.assignments.map((a) => a.plan.title);
    assert.ok(titles.includes('Direct') && titles.includes('ClassPlan'));
    assert.ok(!titles.includes('Unassigned'));
    const other = (await (await call('/student/lesson-plans', `Student:${S_OUT}`)).json()) as { assignments: unknown[] };
    assert.equal(other.assignments.length, 0);
    assert.equal((await call('/student/lesson-plans', t1)).status, 403);
  });

  test('deleting a plan removes its assignments', async () => {
    const { plan } = (await (await call('/staff/lesson-plans', t1, 'POST', { title: 'Temp' })).json()) as { plan: { id: string } };
    await call(`/staff/lesson-plans/${plan.id}/assignments`, t1, 'POST', { classId: C1 });
    assert.equal((await call(`/staff/lesson-plans/${plan.id}`, t1, 'DELETE')).status, 204);
    assert.equal((await repo.listAssignments(plan.id)).length, 0);
  });

  test('supports schedule date range, draft/published status, and publish/unpublish', async () => {
    assert.equal(
      (await call('/staff/lesson-plans', t1, 'POST', {
        title: 'Bad dates',
        startDate: '2026-12-20',
        endDate: '2026-12-10',
      })).status,
      400,
    );
    const createdRes = await call('/staff/lesson-plans', t1, 'POST', {
      title: 'Scheduled Draft',
      activityIds: ['mock-cat'],
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'DRAFT',
    });
    assert.equal(createdRes.status, 201);
    const { plan } = (await createdRes.json()) as {
      plan: { id: string; status: string; startDate: string | null; endDate: string | null };
    };
    assert.equal(plan.status, 'DRAFT');
    assert.ok(plan.startDate && plan.endDate);

    await call(`/staff/lesson-plans/${plan.id}/assignments`, t1, 'POST', { studentId: S_IN });
    const draftCheck = (await (await call('/student/lesson-plans', `Student:${S_IN}`)).json()) as {
      assignments: { plan: { id: string } }[];
    };
    assert.ok(!draftCheck.assignments.some((a) => a.plan.id === plan.id));

    const pub = await call(`/staff/lesson-plans/${plan.id}/publish`, t1, 'POST');
    assert.equal(pub.status, 200);
    const pubCheck = (await (await call('/student/lesson-plans', `Student:${S_IN}`)).json()) as {
      assignments: { plan: { id: string; status: string } }[];
    };
    assert.ok(pubCheck.assignments.some((a) => a.plan.id === plan.id && a.plan.status === 'PUBLISHED'));
  });
});
