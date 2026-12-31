import type { PrismaClient } from '../generated/prisma/client.ts';

export type StoredProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export interface RecordActivityProgressInput {
  studentId: string;
  activityId: string;
  durationSeconds?: number | null;
  completed?: boolean;
  at?: Date;
}

/**
 * Maintains the StudentActivityProgress table whenever a practice attempt is recorded or assessed.
 * Never throws out of the attempt flow if the table hasn't been migrated yet.
 */
export async function recordActivityProgress(
  prisma: PrismaClient,
  input: RecordActivityProgressInput,
): Promise<void> {
  const { studentId, activityId } = input;
  if (!studentId || !activityId) return;

  const now = input.at ?? new Date();
  const addSeconds =
    typeof input.durationSeconds === 'number' &&
    Number.isFinite(input.durationSeconds) &&
    input.durationSeconds > 0
      ? Math.round(input.durationSeconds)
      : 0;

  try {
    const existing = await prisma.studentActivityProgress.findUnique({
      where: { studentId_activityId: { studentId, activityId } },
    });

    if (!existing) {
      const nextStatus: StoredProgressStatus = input.completed ? 'COMPLETED' : 'IN_PROGRESS';
      await prisma.studentActivityProgress.create({
        data: {
          studentId,
          activityId,
          progressStatus: nextStatus,
          timeSpentSeconds: addSeconds,
          attemptCount: 1,
          startedAt: now,
          completedAt: input.completed ? now : null,
        },
      });
      return;
    }

    const alreadyCompleted = existing.progressStatus === 'COMPLETED';
    const nextStatus: StoredProgressStatus =
      alreadyCompleted || input.completed ? 'COMPLETED' : 'IN_PROGRESS';

    await prisma.studentActivityProgress.update({
      where: { id: existing.id },
      data: {
        progressStatus: nextStatus,
        timeSpentSeconds: existing.timeSpentSeconds + addSeconds,
        attemptCount: existing.attemptCount + 1,
        startedAt: existing.startedAt ?? now,
        completedAt: alreadyCompleted ? existing.completedAt : input.completed ? now : null,
      },
    });
  } catch (err) {
    console.warn('StudentActivityProgress sync skipped:', err instanceof Error ? err.message : err);
  }
}
