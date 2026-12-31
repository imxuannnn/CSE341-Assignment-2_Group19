/**
 * Single definition of "which teachers teach a class" and "which activities reach its students".
 * Students only receive activities authored by a teacher of their own class. Putting an activity in a
 * lesson plan for a student (or their class) delivers it even if its own `classIds` leave them out:
 * the plan is the teacher's more specific choice.
 */
import type { PrismaClient } from '../generated/prisma/client.ts';
import { isUuid } from './http.ts';

/** Teachers who own the class or have it in their assigned classes ([] = no class). */
export async function listClassTeacherIds(prisma: PrismaClient, classId: string): Promise<string[]> {
  if (!classId) return [];
  const [cls, assigned] = await Promise.all([
    prisma.classroom.findUnique({ where: { id: classId }, select: { teacherId: true } }),
    prisma.staffUser.findMany({
      where: { role: 'Teacher', assignedClassIds: { has: classId } },
      select: { id: true },
    }),
  ]);
  const ids = new Set(assigned.map((t) => t.id));
  // teacherId is a free-text column; anything but a uuid would break uuid filters.
  if (cls && isUuid(cls.teacherId)) ids.add(cls.teacherId);
  return [...ids];
}

/** Activities in the lesson plans assigned to this student, directly or through their class. */
export async function listAssignedActivityIds(
  prisma: PrismaClient,
  studentId: string,
  classId: string,
): Promise<string[]> {
  const assignments = await prisma.lessonAssignment.findMany({
    where: { OR: [{ studentId }, ...(classId ? [{ classId }] : [])] },
    select: { plan: { select: { activityIds: true } } },
  });
  return [...new Set(assignments.flatMap((a) => a.plan.activityIds))];
}

/** May this student practise the activity? Open to their class, or assigned through a lesson plan. */
export async function canStudentPractise(
  prisma: PrismaClient,
  activity: { id: string; createdBy: string; classIds: string[] },
  studentId: string,
  classId: string,
): Promise<boolean> {
  const teacherIds = await listClassTeacherIds(prisma, classId);
  if (!teacherIds.includes(activity.createdBy)) return false;
  if (isActivityForClass(activity, classId, teacherIds)) return true;
  return (await listAssignedActivityIds(prisma, studentId, classId)).includes(activity.id);
}

/** An empty `classIds` means "every class of the author", never every class in the portal. */
export function isActivityForClass(
  activity: { createdBy: string; classIds: string[] },
  classId: string,
  classTeacherIds: string[],
): boolean {
  return (
    classId !== '' &&
    classTeacherIds.includes(activity.createdBy) &&
    (activity.classIds.length === 0 || activity.classIds.includes(classId))
  );
}
