import { invalid, isUuid, type FieldErrors } from '../shared/http.ts';
import type { LessonPlanStatus } from '../types.ts';

export const LIMITS = { title: 120, description: 1000, goals: 1000, activities: 50 } as const;
export const PLAN_STATUSES: readonly LessonPlanStatus[] = ['DRAFT', 'PUBLISHED'];

export interface PlanInput {
  title: string;
  description: string;
  goals: string;
  activityIds: string[];
  startDate: Date | null;
  endDate: Date | null;
  status: LessonPlanStatus;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v.trim() : undefined;
}

/** `partial` = PUT/PATCH semantics: only validate the fields that are present. */
export function parsePlan(body: unknown, partial = false): Partial<PlanInput> {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const out: Partial<PlanInput> = {};

  if (!partial || src.title !== undefined) {
    const title = str(src.title);
    if (!title) errors.title = 'Please give the plan a title.';
    else if (title.length > LIMITS.title) errors.title = `Title must be ${LIMITS.title} characters or fewer.`;
    else out.title = title;
  }
  for (const key of ['description', 'goals'] as const) {
    if (src[key] === undefined) {
      if (!partial) out[key] = '';
      continue;
    }
    const v = str(src[key]);
    if (v === undefined) errors[key] = `${key} must be text.`;
    else if (v.length > LIMITS[key]) errors[key] = `Must be ${LIMITS[key]} characters or fewer.`;
    else out[key] = v;
  }
  if (!partial || src.activityIds !== undefined) {
    const ids = src.activityIds ?? [];
    if (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string' || !i)) {
      errors.activityIds = 'Activities must be a list of ids.';
    } else if (ids.length > LIMITS.activities) {
      errors.activityIds = `A plan can hold at most ${LIMITS.activities} activities.`;
    } else {
      out.activityIds = [...new Set(ids as string[])];
    }
  }
  for (const dateKey of ['startDate', 'endDate'] as const) {
    if (src[dateKey] === undefined) {
      if (!partial) out[dateKey] = null;
      continue;
    }
    if (src[dateKey] === null || src[dateKey] === '') {
      out[dateKey] = null;
    } else {
      const d = new Date(String(src[dateKey]));
      if (Number.isNaN(d.getTime())) errors[dateKey] = `Invalid ${dateKey === 'startDate' ? 'start' : 'end'} date.`;
      else out[dateKey] = d;
    }
  }
  if (out.startDate && out.endDate && out.endDate.getTime() < out.startDate.getTime()) {
    errors.endDate = 'End date must be on or after the start date.';
  }
  if (src.status !== undefined) {
    if (PLAN_STATUSES.includes(src.status as LessonPlanStatus)) {
      out.status = src.status as LessonPlanStatus;
    } else {
      errors.status = 'Status must be DRAFT or PUBLISHED.';
    }
  } else if (!partial) {
    out.status = 'PUBLISHED';
  }
  if (Object.keys(errors).length > 0) throw invalid(errors);
  return out;
}

export interface AssignmentInput {
  studentId?: string;
  classId?: string;
  dueDate: Date | null;
}

export function parseAssignment(body: unknown): AssignmentInput {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const studentId = str(src.studentId) || undefined;
  const classId = str(src.classId) || undefined;

  if ((studentId ? 1 : 0) + (classId ? 1 : 0) !== 1) {
    errors.target = 'Choose either one student or one class.';
  } else if (studentId && !isUuid(studentId)) {
    errors.studentId = 'Invalid student.';
  }

  let dueDate: Date | null = null;
  if (src.dueDate !== undefined && src.dueDate !== null && src.dueDate !== '') {
    const d = new Date(String(src.dueDate));
    if (Number.isNaN(d.getTime())) errors.dueDate = 'Invalid due date.';
    else dueDate = d;
  }
  if (Object.keys(errors).length > 0) throw invalid(errors);
  return { studentId, classId, dueDate };
}
