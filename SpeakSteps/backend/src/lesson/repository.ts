import type { PrismaClient } from '../generated/prisma/client.ts';

export interface PlanRow {
  id: string;
  title: string;
  description: string;
  goals: string;
  activityIds: string[];
  startDate?: Date | null;
  endDate?: Date | null;
  status?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AssignmentRow {
  id: string;
  planId: string;
  studentId: string | null;
  classId: string | null;
  assignedBy: string;
  dueDate: Date | null;
  status: string;
  createdAt: Date;
}

export interface LessonRepository {
  /** `createdBy` undefined = every plan (administrators). */
  listPlans(createdBy?: string): Promise<PlanRow[]>;
  findPlan(id: string): Promise<PlanRow | null>;
  createPlan(
    data: Pick<PlanRow, 'title' | 'description' | 'goals' | 'activityIds' | 'createdBy'> &
      Partial<Pick<PlanRow, 'startDate' | 'endDate' | 'status'>>,
  ): Promise<PlanRow>;
  updatePlan(
    id: string,
    data: Partial<Pick<PlanRow, 'title' | 'description' | 'goals' | 'activityIds' | 'startDate' | 'endDate' | 'status'>>,
  ): Promise<PlanRow>;
  deletePlan(id: string): Promise<void>;

  listAssignments(planId: string): Promise<AssignmentRow[]>;
  findAssignment(id: string): Promise<AssignmentRow | null>;
  findExistingAssignment(planId: string, target: { studentId?: string; classId?: string }): Promise<AssignmentRow | null>;
  createAssignment(data: { planId: string; studentId?: string; classId?: string; assignedBy: string; dueDate: Date | null }): Promise<AssignmentRow>;
  deleteAssignment(id: string): Promise<void>;

  /** Assignments reaching a student: directly, or through their class. */
  listAssignmentsForStudent(studentId: string, classId: string): Promise<(AssignmentRow & { plan: PlanRow })[]>;
}

export function createPrismaLessonRepository(getPrisma: () => PrismaClient): LessonRepository {
  return {
    listPlans: (createdBy) =>
      getPrisma().lessonPlan.findMany({
        where: createdBy ? { createdBy } : undefined,
        orderBy: { updatedAt: 'desc' },
      }),
    findPlan: (id) => getPrisma().lessonPlan.findUnique({ where: { id } }),
    createPlan: (data) => getPrisma().lessonPlan.create({ data }),
    updatePlan: (id, data) => getPrisma().lessonPlan.update({ where: { id }, data }),
    async deletePlan(id) {
      await getPrisma().lessonPlan.delete({ where: { id } });
    },

    listAssignments: (planId) =>
      getPrisma().lessonAssignment.findMany({ where: { planId }, orderBy: { createdAt: 'desc' } }),
    findAssignment: (id) => getPrisma().lessonAssignment.findUnique({ where: { id } }),
    findExistingAssignment: (planId, target) =>
      getPrisma().lessonAssignment.findFirst({
        where: { planId, ...(target.studentId ? { studentId: target.studentId } : { classId: target.classId }) },
      }),
    createAssignment: (data) => getPrisma().lessonAssignment.create({ data }),
    async deleteAssignment(id) {
      await getPrisma().lessonAssignment.delete({ where: { id } });
    },
    listAssignmentsForStudent: (studentId, classId) =>
      getPrisma().lessonAssignment.findMany({
        where: {
          OR: [{ studentId }, ...(classId ? [{ classId }] : [])],
        },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      }),
  };
}
