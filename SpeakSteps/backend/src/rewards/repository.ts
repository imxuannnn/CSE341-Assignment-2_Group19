import type { PrismaClient } from '../generated/prisma/client.ts';
import type { RewardRepository } from './service.ts';

export function createPrismaRewardRepository(getPrisma: () => PrismaClient): RewardRepository {
  return {
    async getTotals(studentId) {
      const prisma = getPrisma();
      const [student, attAgg] = await Promise.all([
        prisma.student.findUnique({
          where: { id: studentId },
          select: { stars: true, badges: true },
        }),
        prisma.practiceAttempt.aggregate({
          where: { studentId },
          _sum: { starsEarned: true },
        }),
      ]);
      if (!student) return null;
      const attemptStars = attAgg._sum.starsEarned ?? 0;
      const stars = Math.max(student.stars, attemptStars);
      if (stars !== student.stars) {
        await prisma.student.update({ where: { id: studentId }, data: { stars } });
      }
      return { stars, badges: student.badges };
    },
    countTransactions: (studentId) => getPrisma().rewardTransaction.count({ where: { studentId } }),
    listRecent: (studentId, limit) =>
      getPrisma().rewardTransaction.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
    findByCompletionKey: (key) =>
      getPrisma().rewardTransaction.findUnique({ where: { completionKey: key } }),

    recordAward(input) {
      return getPrisma().$transaction(async (tx) => {
        const student = await tx.student.findUniqueOrThrow({
          where: { id: input.studentId },
          select: { stars: true, badges: true },
        });
        const completions = (await tx.rewardTransaction.count({ where: { studentId: input.studentId } })) + 1;
        const stars = student.stars + input.points;
        const newBadges = input.pickBadges({ stars, completions, owned: student.badges });
        const badges = [...student.badges, ...newBadges];

        const transaction = await tx.rewardTransaction.create({
          data: {
            studentId: input.studentId,
            activityRef: input.activityRef,
            activityTitle: input.activityTitle,
            points: input.points,
            reason: input.reason,
            completionKey: input.completionKey,
            badgeAwarded: newBadges.length > 0 ? newBadges.join(', ') : null,
          },
        });
        await tx.student.update({
          where: { id: input.studentId },
          data: { stars, badges },
        });
        return { transaction, stars, badges, newBadges };
      });
    },
  };
}
