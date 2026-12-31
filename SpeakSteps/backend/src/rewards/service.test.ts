import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, test } from 'node:test';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createPrismaRewardRepository } from './repository.ts';
import {
  awardParticipation,
  badgesToUnlock,
  buildSummary,
  PARTICIPATION_POINTS,
  type RewardRepository,
  type RewardTxRow,
} from './service.ts';

function fakeRepo(initial = { stars: 0, badges: [] as string[] }) {
  const student = { ...initial };
  const txs: RewardTxRow[] = [];
  /** Activities finished by practising, which never creates a reward transaction. */
  const practised = new Set<string>();
  const repo: RewardRepository = {
    async getTotals(id) {
      return id === 'missing' ? null : { stars: student.stars, badges: [...student.badges] };
    },
    async countCompletions() {
      return new Set([...practised, ...txs.map((t) => t.activityRef)]).size;
    },
    async addBadges(_id, badges) {
      student.badges.push(...badges);
    },
    async listRecent(_id, limit) {
      return [...txs].reverse().slice(0, limit);
    },
    async findByCompletionKey(key) {
      return txs.find((t) => t.completionKey === key) ?? null;
    },
    async recordAward(input) {
      const stars = student.stars + input.points;
      const newBadges = input.pickBadges({ stars, completions: txs.length + 1, owned: student.badges });
      const transaction: RewardTxRow = {
        id: crypto.randomUUID(),
        studentId: input.studentId,
        activityRef: input.activityRef,
        activityTitle: input.activityTitle,
        points: input.points,
        reason: input.reason,
        badgeAwarded: newBadges.join(', ') || null,
        completionKey: input.completionKey,
        createdAt: new Date(),
      };
      txs.push(transaction);
      student.stars = stars;
      student.badges.push(...newBadges);
      return { transaction, stars, badges: [...student.badges], newBadges };
    },
  };
  return { repo, student, txs, practised };
}

describe('rewards service', () => {
  test('always awards the same participation points (score is not an input)', async () => {
    const { repo } = fakeRepo();
    const a = await awardParticipation(repo, { studentId: 's1', activityRef: 'a1' });
    assert.equal(a.transaction.points, PARTICIPATION_POINTS);
    assert.ok(a.transaction.points > 0);
    assert.equal(a.stars, PARTICIPATION_POINTS);
  });

  test('first completion unlocks "First Step"; star badges unlock at thresholds', async () => {
    const { repo } = fakeRepo();
    const first = await awardParticipation(repo, { studentId: 's1', activityRef: 'a1' });
    assert.deepEqual(first.newBadges, ['First Step']);
    const second = await awardParticipation(repo, { studentId: 's1', activityRef: 'a2' }); // 6 stars
    assert.deepEqual(second.newBadges, ['First Word']);
  });

  test('badges are never granted twice', () => {
    assert.deepEqual(badgesToUnlock({ stars: 30, completions: 12, owned: ['First Word', 'First Step'] }).includes('First Word'), false);
  });

  test('same completionKey is idempotent', async () => {
    const { repo, txs } = fakeRepo();
    await awardParticipation(repo, { studentId: 's1', activityRef: 'a1', completionKey: 'k1' });
    const again = await awardParticipation(repo, { studentId: 's1', activityRef: 'a1', completionKey: 'k1' });
    assert.equal(again.duplicate, true);
    assert.equal(txs.length, 1);
    assert.equal(again.stars, PARTICIPATION_POINTS);
  });

  test('finishing activities by practising unlocks the completion badges once', async () => {
    const { repo, student, practised } = fakeRepo({ stars: 20, badges: ['First Word', 'Brave Speaker', 'Star Listener'] });
    const names = (s: Awaited<ReturnType<typeof buildSummary>>) => s.earnedBadges.map((b) => b.name);

    assert.ok(!names(await buildSummary(repo, 's1')).includes('First Step'), 'nothing finished yet');

    practised.add('a1');
    const first = await buildSummary(repo, 's1');
    assert.ok(names(first).includes('First Step'));
    assert.ok(!first.lockedBadges.some((b) => b.name === 'First Step'));
    await buildSummary(repo, 's1');
    assert.equal(student.badges.filter((b) => b === 'First Step').length, 1);

    for (const id of ['a2', 'a3', 'a4', 'a5']) practised.add(id);
    assert.ok(names(await buildSummary(repo, 's1')).includes('Practice Pal'));
  });

  test('recent rewards mix practice stars and awards, newest first', async () => {
    const at = (day: number) => new Date(Date.UTC(2026, 11, day));
    const attempts = [
      { id: 'p1', activityId: 'a1', word: 'cat', starsEarned: 2, createdAt: at(3) },
      { id: 'p2', activityId: 'a2', word: 'dog', starsEarned: 3, createdAt: at(1) },
    ];
    const award = { id: 't1', studentId: 's1', activityRef: 'a3', activityTitle: 'Say sun', points: 3, reason: '', badgeAwarded: null, completionKey: null, createdAt: at(2) };
    const prisma = {
      practiceAttempt: { findMany: async () => attempts },
      rewardTransaction: { findMany: async () => [award] },
    } as unknown as PrismaClient;
    const recent = await createPrismaRewardRepository(() => prisma).listRecent('s1', 2);
    assert.deepEqual(recent.map((r) => [r.activityTitle, r.points]), [['cat', 2], ['Say sun', 3]]);
  });

  test('unknown student is rejected', async () => {
    const { repo } = fakeRepo();
    await assert.rejects(awardParticipation(repo, { studentId: 'missing', activityRef: 'a' }), /not found/i);
  });

  test('summary lists earned, locked badges and recent history', async () => {
    const { repo } = fakeRepo();
    await awardParticipation(repo, { studentId: 's1', activityRef: 'a1', activityTitle: 'Say cat' });
    const s = await buildSummary(repo, 's1');
    assert.equal(s.stars, PARTICIPATION_POINTS);
    assert.equal(s.completions, 1);
    assert.equal(s.earnedBadges[0].name, 'First Step');
    assert.ok(s.lockedBadges.length > 0);
    assert.equal(s.recent[0].activityTitle, 'Say cat');
  });
});
