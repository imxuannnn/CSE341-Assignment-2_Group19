import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, test } from 'node:test';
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
  const repo: RewardRepository = {
    async getTotals(id) {
      return id === 'missing' ? null : { stars: student.stars, badges: [...student.badges] };
    },
    async countTransactions() {
      return txs.length;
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
  return { repo, student, txs };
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
