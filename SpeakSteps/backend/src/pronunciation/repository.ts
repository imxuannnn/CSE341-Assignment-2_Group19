import type {
  LessonActivity as LessonActivityRow,
  PrismaClient,
  PronunciationTarget as TargetRow,
} from '../generated/prisma/client.ts';
import { listClassTeacherIds, listTeacherClassIds } from '../shared/classTeachers.ts';

export type { LessonActivityRow, TargetRow };

export type ActivityWithTargets = LessonActivityRow & { targets: TargetRow[] };

export interface ActivityCreateData {
  title: string;
  description: string;
  activityType: string;
  difficultyLevel: string;
  classIds: string[];
  createdBy: string;
}

export type ActivityUpdateData = Partial<
  Omit<ActivityCreateData, 'createdBy'> & {
    isPublished: boolean;
    publishedAt: Date | null;
    approvedBy: string | null;
    approvedAt: Date | null;
  }
>;

export interface TargetCreateData {
  lessonActivityId: string;
  targetText: string;
  phonemes: string[];
  articulationGuidance: string;
  referenceVideoLink: string;
  orderIndex: number;
}

export type TargetUpdateData = Partial<{
  targetText: string;
  phonemes: string[];
  articulationGuidance: string;
  articulationImageUrl: string;
  articulationImagePath: string;
  referenceVideoUrl: string;
  referenceVideoPath: string;
  referenceVideoLink: string;
}>;

/** Data access for the pronunciation module. Routes depend only on this interface. */
export interface PronunciationRepository {
  listActivitiesByCreator(createdBy: string): Promise<ActivityWithTargets[]>;
  listAllActivities?(): Promise<ActivityWithTargets[]>;
  findActivity(id: string): Promise<ActivityWithTargets | null>;
  createActivity(data: ActivityCreateData): Promise<LessonActivityRow>;
  updateActivity(id: string, data: ActivityUpdateData): Promise<LessonActivityRow>;
  deleteActivity(id: string): Promise<void>;

  findTarget(id: string): Promise<TargetRow | null>;
  createTarget(data: TargetCreateData): Promise<TargetRow>;
  updateTarget(id: string, data: TargetUpdateData): Promise<TargetRow>;
  deleteTarget(id: string): Promise<void>;
  /** `orderedIds` must be exactly the activity's current target ids. */
  reorderTargets(activityId: string, orderedIds: string[]): Promise<void>;
  /** Marks the activity as changed so students' offline caches refresh. */
  touchActivity(id: string): Promise<void>;

  /** Published activities by these authors that are open to a class. */
  listPublishedForClass(classId: string, authorIds: string[]): Promise<ActivityWithTargets[]>;
  /** Activity ids included in lesson plans assigned directly to this student or their class. */
  listAssignedActivityIdsForStudent?(studentId: string, classId: string): Promise<string[]>;
  /** Teachers of a class ('' = student has no class, so no teachers). */
  listClassTeacherIds(classId: string): Promise<string[]>;
  findStudentClassId(studentId: string): Promise<string | null>;
  /** Class ids a teacher owns or is assigned to. */
  listTeacherClassIds(teacherId: string): Promise<string[]>;
}

const targetOrder = { orderBy: [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }] };

export function createPrismaPronunciationRepository(
  getPrisma: () => PrismaClient,
): PronunciationRepository {
  return {
    async listActivitiesByCreator(createdBy) {
      return getPrisma().lessonActivity.findMany({
        where: { createdBy },
        include: { targets: targetOrder },
        orderBy: { updatedAt: 'desc' },
      });
    },
    async listAllActivities() {
      return getPrisma().lessonActivity.findMany({
        include: { targets: targetOrder },
        orderBy: { updatedAt: 'desc' },
      });
    },
    async findActivity(id) {
      return getPrisma().lessonActivity.findUnique({
        where: { id },
        include: { targets: targetOrder },
      });
    },
    async createActivity(data) {
      return getPrisma().lessonActivity.create({ data });
    },
    async updateActivity(id, data) {
      return getPrisma().lessonActivity.update({ where: { id }, data });
    },
    async deleteActivity(id) {
      await getPrisma().lessonActivity.delete({ where: { id } });
    },

    async findTarget(id) {
      return getPrisma().pronunciationTarget.findUnique({ where: { id } });
    },
    async createTarget(data) {
      return getPrisma().pronunciationTarget.create({ data });
    },
    async updateTarget(id, data) {
      return getPrisma().pronunciationTarget.update({ where: { id }, data });
    },
    async deleteTarget(id) {
      await getPrisma().pronunciationTarget.delete({ where: { id } });
    },
    async reorderTargets(activityId, orderedIds) {
      const prisma = getPrisma();
      await prisma.$transaction(
        orderedIds.map((id, index) =>
          prisma.pronunciationTarget.update({
            where: { id, lessonActivityId: activityId },
            data: { orderIndex: index },
          }),
        ),
      );
    },
    async touchActivity(id) {
      // Editing targets or media invalidates prior Admin approval until re-reviewed.
      await getPrisma().lessonActivity.update({
        where: { id },
        data: { updatedAt: new Date(), approvedBy: null, approvedAt: null },
      });
    },

    async listPublishedForClass(classId, authorIds) {
      return getPrisma().lessonActivity.findMany({
        where: {
          isPublished: true,
          approvedAt: { not: null },
          createdBy: { in: authorIds },
          OR: [{ classIds: { isEmpty: true } }, { classIds: { has: classId } }],
        },
        include: { targets: targetOrder },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      });
    },
    async listAssignedActivityIdsForStudent(studentId, classId) {
      const assignments = await getPrisma().lessonAssignment.findMany({
        where: {
          OR: [{ studentId }, ...(classId ? [{ classId }] : [])],
          plan: { status: { not: 'DRAFT' } },
        },
        select: { plan: { select: { activityIds: true } } },
      });
      return [...new Set(assignments.flatMap((a) => a.plan.activityIds))];
    },
    async listClassTeacherIds(classId) {
      return listClassTeacherIds(getPrisma(), classId);
    },
    async findStudentClassId(studentId) {
      const stu = await getPrisma().student.findUnique({
        where: { id: studentId },
        select: { classId: true },
      });
      return stu ? stu.classId : null;
    },
    async listTeacherClassIds(teacherId) {
      return listTeacherClassIds(getPrisma(), teacherId);
    },
  };
}
