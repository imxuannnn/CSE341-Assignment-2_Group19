/**
 * Single definition of "which teachers teach a class" and "which activities reach its students".
 * Students only receive activities authored by a teacher of their own class.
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
