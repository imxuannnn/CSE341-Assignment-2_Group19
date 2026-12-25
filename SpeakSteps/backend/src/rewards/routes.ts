import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import type pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createPrismaProgressRepository } from '../progress/repository.ts';
import type { UserRole } from '../types.ts';
import { getMondayWeekKey } from './engine.ts';
import { evaluateAndSyncStudentRewards } from './service.ts';

interface AuthReq extends Request {
  auth?: {
    sub: string;
    role: UserRole;
    name: string;
    exp: number;
  };
}

export interface RewardsRouterDeps {
  getPrisma: () => PrismaClient;
  getPool: () => pg.Pool;
  requireAuth: (allowedRoles?: UserRole[]) => RequestHandler;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createRewardsRouter(deps: RewardsRouterDeps): Router {
  const router = Router();
  const staffOnly = deps.requireAuth(['Administrator', 'Teacher']);
  const studentOnly = deps.requireAuth(['Student']);
  const progressRepo = createPrismaProgressRepository(deps.getPrisma, deps.getPool);

  async function resolveStaffAuthorizedStudent(
    req: AuthReq,
    res: Response,
  ): Promise<string | null> {
    const auth = req.auth!;
    const permitted = await progressRepo.isRolePermittedForProgress(auth.role);
    if (!permitted) {
      res.status(403).json({
        error: 'Your role does not have permission to manage student rewards.',
      });
      return null;
    }

    const studentParam = String(req.params.studentId ?? '').trim();
    const student = await progressRepo.findStudentRecord(studentParam);
    if (!student) {
      res.status(404).json({ error: 'Student profile not found.' });
      return null;
    }

    if (auth.role === 'Teacher') {
      const assigned = await progressRepo.isTeacherAssignedToStudent(auth.sub, student);
      if (!assigned) {
        res.status(403).json({
          error: 'Teachers can only view or configure rewards for students in their assigned classes.',
        });
        return null;
      }
    }

    return student.id;
  }

  // --- Teacher / Admin: Retrieve Student Badges & Weekly Streak ---
  router.get('/students/:studentId/rewards', staffOnly, async (req: AuthReq, res) => {
    try {
      const studentUuid = await resolveStaffAuthorizedStudent(req, res);
      if (!studentUuid) return;

      const overview = await evaluateAndSyncStudentRewards({
        studentUuid,
        getPrisma: deps.getPrisma,
        getPool: deps.getPool,
      });
      res.json(overview);
    } catch (error) {
      console.error('Get student rewards error:', error);
      res.status(500).json({ error: 'Unable to load student badges and streak.' });
    }
  });

  // --- Teacher / Admin: Adjust Weekly Practice Goal (1-5 days/week) & Holiday Pause ---
  router.patch('/students/:studentId/streak-settings', staffOnly, async (req: AuthReq, res) => {
    try {
      const studentUuid = await resolveStaffAuthorizedStudent(req, res);
      if (!studentUuid) return;

      const prisma = deps.getPrisma();
      const existing = await prisma.studentStreakConfig.findUnique({
        where: { studentId: studentUuid },
      });

      let weeklyGoalDays = existing?.weeklyGoalDays ?? 2;
      if (req.body?.weeklyGoalDays !== undefined) {
        const parsed = Number(req.body.weeklyGoalDays);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
          res.status(400).json({
            error: 'Weekly practice goal must be between 1 and 5 days per week.',
          });
          return;
        }
        weeklyGoalDays = parsed;
      }

      let isPausedForHoliday = existing?.isPausedForHoliday ?? false;
      const pausedWeekKeys = new Set(existing?.pausedWeekKeys ?? []);
      const currentWeekKey = getMondayWeekKey(new Date());

      if (typeof req.body?.isPausedForHoliday === 'boolean') {
        isPausedForHoliday = req.body.isPausedForHoliday;
        if (isPausedForHoliday) {
          pausedWeekKeys.add(currentWeekKey);
        }
      }

      await prisma.studentStreakConfig.upsert({
        where: { studentId: studentUuid },
        update: {
          weeklyGoalDays,
          isPausedForHoliday,
          pausedWeekKeys: Array.from(pausedWeekKeys),
        },
        create: {
          studentId: studentUuid,
          weeklyGoalDays,
          isPausedForHoliday,
          pausedWeekKeys: Array.from(pausedWeekKeys),
        },
      });

      const overview = await evaluateAndSyncStudentRewards({
        studentUuid,
        getPrisma: deps.getPrisma,
        getPool: deps.getPool,
      });
      res.json(overview);
    } catch (error) {
      console.error('Update streak settings error:', error);
      res.status(500).json({ error: 'Unable to update streak settings.' });
    }
  });

  // --- Teacher / Admin: Configure Individual Word Pronunciation Goal (Voice Champion) ---
  router.post('/students/:studentId/word-goals', staffOnly, async (req: AuthReq, res) => {
    try {
      const studentUuid = await resolveStaffAuthorizedStudent(req, res);
      if (!studentUuid) return;

      const targetWord =
        typeof req.body?.targetWord === 'string' ? req.body.targetWord.trim() : '';
      const targetAccuracy = Number(req.body?.targetAccuracy);

      if (!targetWord) {
        res.status(400).json({ error: 'Target word is required.' });
        return;
      }
      if (!Number.isInteger(targetAccuracy) || targetAccuracy < 1 || targetAccuracy > 100) {
        res.status(400).json({
          error: 'Individual target accuracy must be an integer between 1 and 100.',
        });
        return;
      }

      const prisma = deps.getPrisma();
      await prisma.studentWordGoal.upsert({
        where: {
          studentId_targetWord: {
            studentId: studentUuid,
            targetWord,
          },
        },
        update: {
          targetAccuracy,
          createdBy: req.auth!.name,
        },
        create: {
          studentId: studentUuid,
          targetWord,
          targetAccuracy,
          createdBy: req.auth!.name,
        },
      });

      const overview = await evaluateAndSyncStudentRewards({
        studentUuid,
        getPrisma: deps.getPrisma,
        getPool: deps.getPool,
      });
      res.status(201).json(overview);
    } catch (error) {
      console.error('Save word goal error:', error);
      res.status(500).json({ error: 'Unable to save individual pronunciation goal.' });
    }
  });

  router.delete(
    '/students/:studentId/word-goals/:goalId',
    staffOnly,
    async (req: AuthReq, res) => {
      try {
        const studentUuid = await resolveStaffAuthorizedStudent(req, res);
        if (!studentUuid) return;

        const goalId = String(req.params.goalId ?? '');
        if (!UUID_REGEX.test(goalId)) {
          res.status(404).json({ error: 'Word goal not found.' });
          return;
        }

        const prisma = deps.getPrisma();
        await prisma.studentWordGoal.deleteMany({
          where: { id: goalId, studentId: studentUuid },
        });

        const overview = await evaluateAndSyncStudentRewards({
          studentUuid,
          getPrisma: deps.getPrisma,
          getPool: deps.getPool,
        });
        res.json(overview);
      } catch (error) {
        console.error('Delete word goal error:', error);
        res.status(500).json({ error: 'Unable to remove word goal.' });
      }
    },
  );

  // --- Teacher / Admin: Record Achieved Learning Goal / Learning Plan Completion ---
  router.post(
    '/students/:studentId/learning-goals/achieve',
    staffOnly,
    async (req: AuthReq, res) => {
      try {
        const studentUuid = await resolveStaffAuthorizedStudent(req, res);
        if (!studentUuid) return;

        const kind =
          req.body?.kind === 'LEARNING_PLAN_COMPLETED'
            ? 'LEARNING_PLAN_COMPLETED'
            : 'LEARNING_GOAL_ACHIEVED';
        const referenceId =
          typeof req.body?.referenceId === 'string' && req.body.referenceId.trim()
            ? req.body.referenceId.trim()
            : `goal-${Date.now()}`;
        const metadata =
          typeof req.body?.label === 'string' ? req.body.label.trim() : '';

        const prisma = deps.getPrisma();
        await prisma.studentAchievementEvent.create({
          data: {
            studentId: studentUuid,
            eventType: kind,
            referenceId,
            metadata,
          },
        });

        const overview = await evaluateAndSyncStudentRewards({
          studentUuid,
          getPrisma: deps.getPrisma,
          getPool: deps.getPool,
        });
        res.status(201).json(overview);
      } catch (error) {
        console.error('Achieve learning goal error:', error);
        res.status(500).json({ error: 'Unable to record learning goal achievement.' });
      }
    },
  );

  // --- Student: Personal Rewards, Badges & Weekly Streak ---
  router.get('/student/rewards', studentOnly, async (req: AuthReq, res) => {
    try {
      const overview = await evaluateAndSyncStudentRewards({
        studentUuid: req.auth!.sub,
        getPrisma: deps.getPrisma,
        getPool: deps.getPool,
      });
      res.json(overview);
    } catch (error) {
      console.error('Get student personal rewards error:', error);
      res.status(500).json({ error: 'Unable to load your badges and streak.' });
    }
  });

  // --- Student: Record Reference Audio Listen / Learning Session Participation ---
  router.post('/student/engagement-events', studentOnly, async (req: AuthReq, res) => {
    try {
      const eventType =
        req.body?.eventType === 'REFERENCE_AUDIO_LISTENED'
          ? 'REFERENCE_AUDIO_LISTENED'
          : req.body?.eventType === 'LEARNING_SESSION'
            ? 'LEARNING_SESSION'
            : null;

      if (!eventType) {
        res.status(400).json({
          error: 'Invalid eventType. Expected REFERENCE_AUDIO_LISTENED or LEARNING_SESSION.',
        });
        return;
      }

      const referenceId =
        typeof req.body?.referenceId === 'string' ? req.body.referenceId.trim() : '';

      const prisma = deps.getPrisma();
      await prisma.studentAchievementEvent.create({
        data: {
          studentId: req.auth!.sub,
          eventType,
          referenceId,
        },
      });

      const overview = await evaluateAndSyncStudentRewards({
        studentUuid: req.auth!.sub,
        getPrisma: deps.getPrisma,
        getPool: deps.getPool,
      });
      res.status(201).json(overview);
    } catch (error) {
      console.error('Record engagement event error:', error);
      res.status(500).json({ error: 'Unable to record learning engagement.' });
    }
  });

  return router;
}
