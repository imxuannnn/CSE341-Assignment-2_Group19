/**
 * Rewards REST routes (M3). Mounted under /api by server.ts.
 *
 *   POST /api/rewards/award             <- the reusable endpoint M4 will call on completion
 *   GET  /api/rewards/summary/:studentId   ('me' for the signed-in student)
 *
 * Award body: { studentId?, activityRef, activityTitle?, completionKey? }
 * There is deliberately no score field: rewards are for participation only.
 */
import express from 'express';
import type { Request, RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import { authOf, errorHandler, forbidden, handle, HttpError, invalid, isUuid } from '../shared/http.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import { awardParticipation, buildSummary, type RewardRepository } from './service.ts';

export interface RewardsRouterDeps {
  repo: RewardRepository;
  scope: StudentScope;
  requireAuth: (roles: UserRole[]) => RequestHandler;
  logActivity?: (account: string, action: string) => Promise<void>;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function createRewardsRouter(deps: RewardsRouterDeps) {
  const router = express.Router();
  const auth = deps.requireAuth(['Administrator', 'Teacher', 'Student']);

  async function target(req: Request, raw: string | undefined): Promise<string> {
    const caller = authOf(req);
    const id = !raw || raw === 'me' ? caller.sub : raw;
    if ((!raw || raw === 'me') && caller.role !== 'Student') {
      throw invalid({ studentId: 'Please choose a student.' });
    }
    if (!isUuid(id)) throw new HttpError(404, 'Student not found.');
    if (!(await deps.scope.canAccessStudent(caller, id))) {
      if (caller.role === 'Student') throw forbidden();
      throw new HttpError(404, 'Student not found.');
    }
    return id;
  }

  router.post(
    '/rewards/award',
    auth,
    handle(async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const errors: Record<string, string> = {};
      const activityRef = str(body.activityRef);
      if (!activityRef) errors.activityRef = 'activityRef is required.';
      else if (activityRef.length > 100) errors.activityRef = 'activityRef is too long.';
      const activityTitle = str(body.activityTitle).slice(0, 120);
      const completionKey = str(body.completionKey);
      if (completionKey.length > 150) errors.completionKey = 'completionKey is too long.';
      if (Object.keys(errors).length > 0) throw invalid(errors);

      const studentId = await target(req, str(body.studentId) || undefined);
      const result = await awardParticipation(deps.repo, {
        studentId,
        activityRef,
        activityTitle,
        completionKey: completionKey || null,
      });
      if (!result.duplicate) {
        void deps.logActivity?.(authOf(req).name, `Reward awarded to student ${studentId} for ${activityRef}`);
      }
      res.status(result.duplicate ? 200 : 201).json({
        transaction: {
          id: result.transaction.id,
          activityRef: result.transaction.activityRef,
          activityTitle: result.transaction.activityTitle,
          points: result.transaction.points,
          reason: result.transaction.reason,
          badgeAwarded: result.transaction.badgeAwarded,
          createdAt: result.transaction.createdAt.toISOString(),
        },
        stars: result.stars,
        badges: result.badges,
        newBadges: result.newBadges,
        duplicate: result.duplicate,
      });
    }),
  );

  router.get(
    '/rewards/summary/:studentId',
    auth,
    handle(async (req, res) => {
      const id = await target(req, req.params.studentId);
      res.json(await buildSummary(deps.repo, id));
    }),
  );

  router.use(errorHandler);
  return router;
}
