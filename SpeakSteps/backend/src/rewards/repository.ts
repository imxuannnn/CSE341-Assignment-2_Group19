import type { PrismaClient } from '../generated/prisma/client.ts';
import type { RewardRepository, RewardTxRow } from './service.ts';

/** Different activities finished: earned a star by practising, or awarded through the rewards API. */
async function finishedActivityIds(
  db: Pick<PrismaClient, 'practiceAttempt' | 'rewardTransaction'>,
  studentId: string,
): Promise<Set<string>> {
  const [attempts, awards] = await Promise.all([
    db.practiceAttempt.findMany({
      where: { studentId, starsEarned: { gte: 1 } },
      distinct: ['activityId'],
      select: { activityId: true },
    }),
    db.rewardTransaction.findMany({
      where: { studentId },
      distinct: ['activityRef'],
      select: { activityRef: true },
    }),
  ]);
  return new Set([...attempts.map((a) => a.activityId), ...awards.map((a) => a.activityRef)]);
}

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
    countCompletions: async (studentId) => (await finishedActivityIds(getPrisma(), studentId)).size,
    async addBadges(studentId, badges) {
      for (const badge of badges) {
        // The condition keeps two requests at the same time from adding a badge twice.
        await getPrisma().student.updateMany({
          where: { id: studentId, NOT: { badges: { has: badge } } },
          data: { badges: { push: badge } },
        });
      }
    },
    async listRecent(studentId, limit) {
      const prisma = getPrisma();
      const newest = { orderBy: { createdAt: 'desc' as const }, take: limit };
      const [awards, attempts] = await Promise.all([
        prisma.rewardTransaction.findMany({ where: { studentId }, ...newest }),
        prisma.practiceAttempt.findMany({
          where: { studentId, starsEarned: { gte: 1 } },
          select: { id: true, activityId: true, word: true, starsEarned: true, createdAt: true },
          ...newest,
        }),
      ]);
      const practice = attempts.map(
        (a): RewardTxRow => ({
          id: a.id,
          studentId,
          activityRef: a.activityId,
          activityTitle: a.word,
          points: a.starsEarned,
          reason: 'Practised a word',
          badgeAwarded: null,
          completionKey: null,
          createdAt: a.createdAt,
        }),
      );
      return [...awards, ...practice]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },
    findByCompletionKey: (key) =>
      getPrisma().rewardTransaction.findUnique({ where: { completionKey: key } }),

    recordAward(input) {
      return getPrisma().$transaction(async (tx) => {
        const student = await tx.student.findUniqueOrThrow({
          where: { id: input.studentId },
          select: { stars: true, badges: true },
        });
        const completions = (await finishedActivityIds(tx, input.studentId)).add(input.activityRef).size;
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
