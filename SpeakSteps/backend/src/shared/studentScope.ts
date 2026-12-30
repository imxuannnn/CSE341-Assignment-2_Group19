/**
 * Read-only lookups against M1 (students / classes / teacher ownership) used to enforce
 * "teachers only manage their own students/classes; students only see their own data".
 * M3 modules depend on this interface, never on M1 tables directly.
 */
import type { PrismaClient } from '../generated/prisma/client.ts';
import { listClassTeacherIds } from './classTeachers.ts';
import type { AuthInfo } from './http.ts';

export interface StudentRef {
  id: string;
  name: string;
  classId: string;
}

export interface StudentScope {
  findStudent(id: string): Promise<StudentRef | null>;
  findClass(classId: string): Promise<{ id: string; name: string } | null>;
  classExists(classId: string): Promise<boolean>;
  teacherClassIds(teacherId: string): Promise<string[]>;
  /** Teachers of a class ('' = none). */
  classTeacherIds(classId: string): Promise<string[]>;
  /** Student: only themselves. Teacher: students in their classes, or in no class yet. Admin: everyone. */
  canAccessStudent(auth: AuthInfo, studentId: string): Promise<boolean>;
  /** Like canAccessStudent, but a teacher must actually teach the student (no unassigned students). */
  isOwnStudent(auth: AuthInfo, studentId: string): Promise<boolean>;
  /** Teacher: their classes. Admin: every class. Students never manage classes. */
  canManageClass(auth: AuthInfo, classId: string): Promise<boolean>;
}

export function createPrismaStudentScope(getPrisma: () => PrismaClient): StudentScope {
  const scope: StudentScope = {
    async findStudent(id) {
      const s = await getPrisma().student.findUnique({
        where: { id },
        select: { id: true, name: true, classId: true },
      });
      return s ?? null;
    },
    async findClass(classId) {
      if (!classId) return null;
      return getPrisma().classroom.findUnique({ where: { id: classId }, select: { id: true, name: true } });
    },
    async classExists(classId) {
      return (await scope.findClass(classId)) !== null;
    },
    async teacherClassIds(teacherId) {
      const prisma = getPrisma();
      const [teacher, owned] = await Promise.all([
        prisma.staffUser.findUnique({ where: { id: teacherId }, select: { assignedClassIds: true } }),
        prisma.classroom.findMany({ where: { teacherId }, select: { id: true } }),
      ]);
      return [...new Set([...(teacher?.assignedClassIds ?? []), ...owned.map((c) => c.id)])];
    },
    classTeacherIds: (classId) => listClassTeacherIds(getPrisma(), classId),
    async canAccessStudent(auth, studentId) {
      if (auth.role === 'Student') return auth.sub === studentId;
      const student = await scope.findStudent(studentId);
      if (!student) return false;
      if (auth.role === 'Administrator') return true;
      // Match M1 (/api/workspace & PUT /api/staff/students/:id): teachers can access unassigned students.
      if (!student.classId) return true;
      return (await scope.teacherClassIds(auth.sub)).includes(student.classId);
    },
    async isOwnStudent(auth, studentId) {
      if (!(await scope.canAccessStudent(auth, studentId))) return false;
      return auth.role !== 'Teacher' || Boolean((await scope.findStudent(studentId))?.classId);
    },
    async canManageClass(auth, classId) {
      if (auth.role === 'Student') return false;
      if (!(await scope.classExists(classId))) return false;
      if (auth.role === 'Administrator') return true;
      return (await scope.teacherClassIds(auth.sub)).includes(classId);
    },
  };
  return scope;
}

