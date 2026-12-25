import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import type { ActivityCatalog } from './activityCatalog.ts';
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
  async countAssignmentsByPlan(ids) {
    const out: Record<string, number> = {};
    for (const a of assignments.values()) if (ids.includes(a.planId)) out[a.planId] = (out[a.planId] ?? 0) + 1;
    return out;
  },
  async listAssignmentsForStudent(studentId, classId) {
    return [...assignments.values()]
      .filter((a) => a.studentId === studentId || (classId && a.classId === classId))
      .map((a) => ({ ...a, plan: plans.get(a.planId)! }));
  },
};

const catalog: ActivityCatalog = {
  async listForTeacher() { return [...MOCK_ACTIVITIES]; },
  async resolve(ids) { return MOCK_ACTIVITIES.filter((m) => ids.includes(m.id)); },
};

const teacherClasses: Record<string, string[]> = { [T1]: [C1], [T2]: [C2] };
const studentClass: Record<string, string> = { [S_IN]: C1, [S_OUT]: C2 };
const scope: StudentScope = {
  async findStudent(id) { return id in studentClass ? { id, name: 'Kid', classId: studentClass[id] } : null; },
  async findClass(id) { return id === C1 || id === C2 ? { id, name: id } : null; },
  async classExists(id) { return id === C1 || id === C2; },
  async teacherClassIds(t) { return teacherClasses[t] ?? []; },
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
});
