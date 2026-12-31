/**
 * The ONLY place M3 looks up pronunciation activities.
 *
 * Today it reads M2's LessonActivity table (a teacher's own activities,
 * drafts included) and falls back to the placeholder list when they have none yet. To swap the source later,
 * provide another `ActivityCatalog` implementation to the lesson router; nothing else changes.
 */
import type { PrismaClient } from '../generated/prisma/client.ts';
import { isUuid } from '../shared/http.ts';
import { MOCK_ACTIVITIES, MOCK_ACTIVITY_PREFIX, type ActivitySummary } from './mockActivities.ts';

export type { ActivitySummary };

export interface ResolveActivitiesOptions {
  /** When true, only return published & admin-approved activities open to `classId` (no mock placeholders). */
  studentVisibleOnly?: boolean;
  classId?: string;
}

export interface ActivityCatalog {
  /** Activities a teacher may put into a plan: their own. `undefined` = everyone's (administrators). */
  listForTeacher(teacherId?: string): Promise<ActivitySummary[]>;
  /**
   * Known activities among `ids`, in the order given. Unknown ids are dropped,
   * and so are activities by anyone outside `authorIds` when it is given.
   */
  resolve(
    ids: string[],
    authorIds?: string[],
    options?: ResolveActivitiesOptions,
  ): Promise<ActivitySummary[]>;
}

type M2Row = {
  id: string;
  title: string;
  description: string;
  targets: { targetText: string; orderIndex: number }[];
};

function fromM2(row: M2Row): ActivitySummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    targetWords: [...row.targets].sort((a, b) => a.orderIndex - b.orderIndex).map((t) => t.targetText),
    source: 'm2',
  };
}

const include = { targets: { select: { targetText: true, orderIndex: true } } } as const;

export function createActivityCatalog(getPrisma: () => PrismaClient): ActivityCatalog {
  const mockById = new Map(MOCK_ACTIVITIES.map((m) => [m.id, m]));
  return {
    async listForTeacher(teacherId) {
      const rows = await getPrisma().lessonActivity.findMany({
        where: teacherId ? { createdBy: teacherId } : undefined,
        include,
        orderBy: { createdAt: 'desc' },
      });
      return rows.length > 0 ? rows.map(fromM2) : [...MOCK_ACTIVITIES];
    },
    async resolve(ids, authorIds, options) {
      const realIds = ids.filter(isUuid);
      const studentOnly = Boolean(options?.studentVisibleOnly);
      const classId = options?.classId;
      const rows = realIds.length
        ? await getPrisma().lessonActivity.findMany({
            where: {
              id: { in: realIds },
              ...(authorIds ? { createdBy: { in: authorIds } } : {}),
              ...(studentOnly
                ? {
                    isPublished: true,
                    approvedAt: { not: null },
                    ...(classId
                      ? { OR: [{ classIds: { isEmpty: true } }, { classIds: { has: classId } }] }
                      : {}),
                  }
                : {}),
            },
            include,
          })
        : [];
      const real = new Map(rows.map((r) => [r.id, fromM2(r)]));
      return ids
        .map((id) =>
          !studentOnly && id.startsWith(MOCK_ACTIVITY_PREFIX) ? mockById.get(id) : real.get(id),
        )
        .filter((a): a is ActivitySummary => Boolean(a));
    },
  };
}
