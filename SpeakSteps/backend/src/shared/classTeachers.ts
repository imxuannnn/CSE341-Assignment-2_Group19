/**
 * Single definition of "which teachers teach a class", "which classes a teacher owns",
 * and "which activities reach a class's students".
 */
import type { PrismaClient } from '../generated/prisma/client.ts';
import { isUuid } from './http.ts';

/** Class ids a teacher owns (`classroom.teacherId`) or is assigned to (`staffUser.assignedClassIds`). */
export async function listTeacherClassIds(
  prisma: PrismaClient,
  teacherId: string,
): Promise<string[]> {
  if (!teacherId) return [];
  const [teacher, owned] = await Promise.all([
    prisma.staffUser.findUnique({ where: { id: teacherId }, select: { assignedClassIds: true } }),
    prisma.classroom.findMany({ where: { teacherId }, select: { id: true } }),
  ]);
  return [...new Set([...(teacher?.assignedClassIds ?? []), ...owned.map((c) => c.id)])];
}

/** Teachers who own the class or have it in their assigned classes ([] = no class). */
export async function listClassTeacherIds(prisma: PrismaClient, classId: string): Promise<string[]> {
  if (!classId) return [];
  const [cls, assigned] = await Promise.all([
    prisma.classroom.findUnique({ where: { id: classId }, select: { teacherId: true } }),
    prisma.staffUser.findMany({
      where: { role: 'Teacher', status: 'Active', assignedClassIds: { has: classId } },
      select: { id: true },
    }),
  ]);
  const ids = new Set(assigned.map((t) => t.id));
  if (cls && isUuid(cls.teacherId)) ids.add(cls.teacherId);
  return [...ids];
}

/** Active Administrator user ids (used so Admin-assigned lesson plans remain visible to students). */
export async function listAdminIds(prisma: PrismaClient): Promise<string[]> {
  const admins = await prisma.staffUser.findMany({
    where: { role: 'Administrator', status: 'Active' },
    select: { id: true },
  });
  return admins.map((a) => a.id);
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
