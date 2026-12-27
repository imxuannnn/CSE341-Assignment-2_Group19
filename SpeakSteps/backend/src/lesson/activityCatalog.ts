/**
 * The ONLY place M3 looks up pronunciation activities.
 *
 * Today it reads M2's LessonActivity table (published activities, plus the teacher's own drafts)
 * and falls back to the placeholder list when M2 has nothing yet. To swap the source later,
 * provide another `ActivityCatalog` implementation to the lesson router; nothing else changes.
 */
import type { PrismaClient } from '../generated/prisma/client.ts';
import { isUuid } from '../shared/http.ts';
import { MOCK_ACTIVITIES, MOCK_ACTIVITY_PREFIX, type ActivitySummary } from './mockActivities.ts';

export type { ActivitySummary };

export interface ActivityCatalog {
  /** Activities a teacher may put into a plan. */
  listForTeacher(teacherId: string): Promise<ActivitySummary[]>;
  /** Known activities among `ids`, in the order given. Unknown ids are dropped. */
  resolve(ids: string[]): Promise<ActivitySummary[]>;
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
        where: { OR: [{ isPublished: true }, { createdBy: teacherId }] },
        include,
        orderBy: { createdAt: 'desc' },
      });
      return rows.length > 0 ? rows.map(fromM2) : [...MOCK_ACTIVITIES];
    },
    async resolve(ids) {
      const realIds = ids.filter(isUuid);
      const rows = realIds.length
        ? await getPrisma().lessonActivity.findMany({ where: { id: { in: realIds } }, include })
        : [];
      const real = new Map(rows.map((r) => [r.id, fromM2(r)]));
      return ids
        .map((id) => (id.startsWith(MOCK_ACTIVITY_PREFIX) ? mockById.get(id) : real.get(id)))
        .filter((a): a is ActivitySummary => Boolean(a));
    },
  };
}
