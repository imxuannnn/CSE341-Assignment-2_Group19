/**
 * Rewards (M3): participation-based stars and badges.
 *
 * Rules:
 *  - Completing an activity ALWAYS earns PARTICIPATION_POINTS stars. Scores are never an input,
 *    so a low score can never reduce (or withhold) a reward.
 *  - Badges unlock from total stars or number of completed activities, and are never removed.
 *
 * `awardParticipation` is the reusable entry point: the HTTP route calls it today and M4
 * can import it directly (or POST /api/rewards/award) once recording/assessment exists.
 */
import { HttpError } from '../shared/http.ts';

export const PARTICIPATION_POINTS = 3;

export interface BadgeDefinition {
  name: string;
  description: string;
  kind: 'stars' | 'completions';
  threshold: number;
}

/** The four star badges keep M1's existing names so both award paths agree. */
export const BADGES: readonly BadgeDefinition[] = [
  { name: 'First Step', description: 'Finish your first activity', kind: 'completions', threshold: 1 },
  { name: 'First Word', description: 'Collect 5 stars', kind: 'stars', threshold: 5 },
  { name: 'Brave Speaker', description: 'Collect 10 stars', kind: 'stars', threshold: 10 },
  { name: 'Practice Pal', description: 'Finish 5 activities', kind: 'completions', threshold: 5 },
  { name: 'Star Listener', description: 'Collect 15 stars', kind: 'stars', threshold: 15 },
  { name: 'Voice Champion', description: 'Collect 25 stars', kind: 'stars', threshold: 25 },
  { name: 'Super Speaker', description: 'Finish 10 activities', kind: 'completions', threshold: 10 },
];

export function badgesToUnlock(ctx: { stars: number; completions: number; owned: string[] }): string[] {
  const owned = new Set(ctx.owned);
  return BADGES.filter(
    (b) => !owned.has(b.name) && (b.kind === 'stars' ? ctx.stars : ctx.completions) >= b.threshold,
  ).map((b) => b.name);
}

export interface RewardTxRow {
  id: string;
  studentId: string;
  activityRef: string;
  activityTitle: string;
  points: number;
  reason: string;
  badgeAwarded: string | null;
  completionKey: string | null;
  createdAt: Date;
}

export interface RecordAwardInput {
  studentId: string;
  activityRef: string;
  activityTitle: string;
  points: number;
  reason: string;
  completionKey: string | null;
  /** Called inside the repository's transaction with post-award totals. */
  pickBadges: (ctx: { stars: number; completions: number; owned: string[] }) => string[];
}

export interface RewardRepository {
  getTotals(studentId: string): Promise<{ stars: number; badges: string[] } | null>;
  /** Number of different activities the student has finished (at least one star earned). */
  countCompletions(studentId: string): Promise<number>;
  /** Adds badges the student does not own yet. Safe to repeat. */
  addBadges(studentId: string, badges: string[]): Promise<void>;
  /** Newest first: stars earned by practising, plus awards made through the rewards API. */
  listRecent(studentId: string, limit: number): Promise<RewardTxRow[]>;
  findByCompletionKey(key: string): Promise<RewardTxRow | null>;
  /** Atomically: insert the transaction + bump Student.stars + merge new badges. */
  recordAward(input: RecordAwardInput): Promise<{
    transaction: RewardTxRow;
    stars: number;
    badges: string[];
    newBadges: string[];
  }>;
}

export interface AwardRequest {
  studentId: string;
  activityRef: string;
  activityTitle?: string;
  completionKey?: string | null;
}

export interface AwardResult {
  transaction: RewardTxRow;
  stars: number;
  badges: string[];
  newBadges: string[];
  /** true when the same completionKey was already rewarded (nothing new was granted). */
  duplicate: boolean;
}

export async function awardParticipation(
  repo: RewardRepository,
  req: AwardRequest,
): Promise<AwardResult> {
  const key = req.completionKey || null;
  if (key) {
    const existing = await repo.findByCompletionKey(key);
    if (existing) {
      const totals = await repo.getTotals(existing.studentId);
      return {
        transaction: existing,
        stars: totals?.stars ?? 0,
        badges: totals?.badges ?? [],
        newBadges: [],
        duplicate: true,
      };
    }
  }
  if (!(await repo.getTotals(req.studentId))) throw new HttpError(404, 'Student not found.');

  const result = await repo.recordAward({
    studentId: req.studentId,
    activityRef: req.activityRef,
    activityTitle: req.activityTitle ?? '',
    points: PARTICIPATION_POINTS,
    reason: 'Completed an activity',
    completionKey: key,
    pickBadges: badgesToUnlock,
  });
  return { ...result, duplicate: false };
}

export async function buildSummary(repo: RewardRepository, studentId: string) {
  const [totals, completions, recent] = await Promise.all([
    repo.getTotals(studentId),
    repo.countCompletions(studentId),
    repo.listRecent(studentId, 10),
  ]);
  if (!totals) throw new HttpError(404, 'Student not found.');
  // Practising does not go through `awardParticipation`, so badges it unlocked are granted here:
  // after every assessed attempt and whenever the rewards page opens (which also catches up
  // students who qualified earlier).
  const unlocked = badgesToUnlock({ stars: totals.stars, completions, owned: totals.badges });
  if (unlocked.length > 0) await repo.addBadges(studentId, unlocked);
  const badges = [...totals.badges, ...unlocked];
  const owned = new Set(badges);
  const describe = (b: BadgeDefinition) => ({ name: b.name, description: b.description });
  return {
    studentId,
    stars: totals.stars,
    completions,
    pointsPerActivity: PARTICIPATION_POINTS,
    // Badges that exist outside the catalog (e.g. added by M1 later) are still shown.
    earnedBadges: badges.map((name) => {
      const def = BADGES.find((b) => b.name === name);
      return { name, description: def?.description ?? '' };
    }),
    lockedBadges: BADGES.filter((b) => !owned.has(b.name)).map(describe),
    recent: recent.map((t) => ({
      id: t.id,
      activityRef: t.activityRef,
      activityTitle: t.activityTitle,
      points: t.points,
      reason: t.reason,
      badgeAwarded: t.badgeAwarded,
      createdAt: t.createdAt.toISOString(),
    })),
  };
}

export type RewardSummary = Awaited<ReturnType<typeof buildSummary>>;
