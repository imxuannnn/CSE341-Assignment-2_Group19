import { apiFetch } from '../lib/api.ts';
import { fetchWithCache } from '../offline/dashboardExtras.ts';
import type { LessonPlanStatus } from '../types.ts';

export interface ActivitySummary {
  id: string;
  title: string;
  description: string;
  targetWords: string[];
  source: 'm2' | 'placeholder';
}

export interface LessonPlan {
  id: string;
  title: string;
  description: string;
  goals: string;
  activityIds: string[];
  startDate: string | null;
  endDate: string | null;
  status: LessonPlanStatus;
  activities?: ActivitySummary[];
  assignments?: PlanAssignment[];
  assignmentCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlanInput {
  title: string;
  description: string;
  goals: string;
  activityIds: string[];
  startDate?: string | null;
  endDate?: string | null;
  status?: LessonPlanStatus;
}

export interface PlanAssignment {
  id: string;
  planId: string;
  targetType: 'student' | 'class';
  studentId: string | null;
  classId: string | null;
  targetName: string;
  dueDate: string | null;
  status: string;
  createdAt: string;
}

export interface StudentAssignedPlan {
  assignmentId: string;
  assignedVia: 'student' | 'class';
  dueDate: string | null;
  status: string;
  plan: LessonPlan;
}

const base = '/api/staff/lesson-plans';
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const lessonApi = {
  list: (token: string) => apiFetch<{ plans: LessonPlan[] }>(base, {}, token).then((r) => r.plans),
  activities: (token: string) =>
    apiFetch<{ activities: ActivitySummary[] }>(`${base}/activities`, {}, token).then((r) => r.activities),
  get: (token: string, id: string) =>
    apiFetch<{ plan: LessonPlan; assignments: PlanAssignment[] }>(`${base}/${id}`, {}, token),
  create: (token: string, input: PlanInput) =>
    apiFetch<{ plan: LessonPlan }>(base, json('POST', input), token).then((r) => r.plan),
  update: (token: string, id: string, input: Partial<PlanInput>) =>
    apiFetch<{ plan: LessonPlan }>(`${base}/${id}`, json('PUT', input), token).then((r) => r.plan),
  remove: (token: string, id: string) => apiFetch<unknown>(`${base}/${id}`, json('DELETE'), token),
  assign: (token: string, id: string, target: { studentId?: string; classId?: string; dueDate?: string }) =>
    apiFetch<{ assignment: PlanAssignment }>(`${base}/${id}/assignments`, json('POST', target), token).then(
      (r) => r.assignment,
    ),
  unassign: (token: string, id: string, assignmentId: string) =>
    apiFetch<unknown>(`${base}/${id}/assignments/${assignmentId}`, json('DELETE'), token),

  /** Student: assigned plans (network first, IndexedDB `dashboardCache` when offline). */
  loadAssigned: (studentId: string, token: string) =>
    fetchWithCache<StudentAssignedPlan[]>(studentId, 'lessonPlans', () =>
      apiFetch<{ assignments: StudentAssignedPlan[] }>('/api/student/lesson-plans', {}, token).then(
        (r) => r.assignments,
      ),
    ),
};
