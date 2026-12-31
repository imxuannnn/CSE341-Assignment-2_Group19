import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { Pool } from 'pg';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { buildActivityCompletionOverview } from './analytics.ts';
import { createPrismaProgressRepository } from './repository.ts';
import type { DateRangeFilter, RawStudentRecord } from './types.ts';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

function progressLog(prefix: string, activityId: string) {
  const payload = JSON.stringify({
    studentId: STUDENT_ID,
    activityId,
    status: 'Completed',
    progressPct: 100,
  });
  return {
    id: `${prefix}${STUDENT_ID}-${activityId}`,
    action: `[DEMO_PROGRESS:${payload}]`,
    createdAt: new Date('2026-12-20T00:00:00Z'),
  };
}

const logs = [progressLog('prog-', 'act-1'), progressLog('demo-prog-', 'act-2')];
const lesson = (id: string, classIds: string[] = []) => ({
  id,
  title: id,
  activityType: 'WORD',
  difficultyLevel: 'BEGINNER',
  isPublished: true,
  classIds,
  createdBy: 'teacher-1',
  createdAt: new Date('2026-12-01T00:00:00Z'),
});

const fakePrisma = {
  classroom: {
    findUnique: async () => ({ id: 'c1', classCode: 'C1', name: 'Class 1', teacherId: 'teacher-1' }),
  },
  staffUser: { findMany: async () => [{ id: 'teacher-1', name: 'T', assignedClassIds: ['c1'] }] },
  practiceAttempt: { findMany: async () => [] },
  activityLog: {
    findMany: async ({ where }: { where: { OR: Array<{ id: { startsWith: string } }> } }) =>
      logs.filter((l) => where.OR.some((o) => l.id.startsWith(o.id.startsWith))),
  },
} as unknown as PrismaClient;

const fakePool = {
  query: async (sql: string) => {
    if (sql.includes('information_schema')) {
      return {
        rows: ['lesson_plans', 'lesson_assignments', 'lesson_activities'].map((table_name) => ({
          table_name,
          column_name: 'id',
        })),
      };
    }
    if (sql.includes('"lesson_plans"')) {
      return { rows: [{ activityIds: ['act-1', 'other-class'] }] };
    }
    if (sql.includes('"lesson_activities"')) {
      return { rows: [lesson('act-1'), lesson('act-2', ['c1']), lesson('other-class', ['c2']), lesson('hidden', ['c2'])] };
    }
    return { rows: [] };
  },
} as unknown as Pool;

async function loadCompletion() {
  const repo = createPrismaProgressRepository(
    () => fakePrisma,
    () => fakePool,
  );
  const student = { id: STUDENT_ID, classId: 'c1', stars: 0, badges: [] };
  const dataset = await repo.loadStudentProgressDataset(
    student as unknown as RawStudentRecord,
    { startDate: null, endDate: null } as unknown as DateRangeFilter,
  );
  return buildActivityCompletionOverview({
    assignedActivities: dataset.assignedActivities,
    progressRecords: dataset.progressRecords,
    allSyncedAttempts: [],
    periodAttempts: [],
  });
}

describe('Activity completion records', () => {
  test('real completions count in production, demo seed completions do not', async () => {
    process.env.NODE_ENV = 'production';
    const completion = await loadCompletion();
    assert.equal(completion.completed, 1);
    assert.equal(completion.completionRatePct, 33.3);
  });

  test('demo seed completions still count in development', async () => {
    process.env.NODE_ENV = 'development';
    assert.equal((await loadCompletion()).completed, 2);
  });

  test('counts lessons from a plan or published to the class, as on the student dashboard', async () => {
    const ids = (await loadCompletion()).activities.map((a) => a.activityId);
    assert.deepEqual(ids, ['act-1', 'act-2', 'other-class']);
  });
});
