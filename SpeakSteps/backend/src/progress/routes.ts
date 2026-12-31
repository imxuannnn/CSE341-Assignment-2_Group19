import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import type { UserRole } from '../types.ts';
import {
  buildAccuracyTrend,
  buildActivityCompletionOverview,
  buildEngagementStatistics,
  buildImprovementIndicators,
  buildLearningProgressSummary,
  buildPhonemePerformance,
  buildRewardsDetail,
  buildStudentProfileSummary,
  buildTargetWordPerformance,
  computeAverageAccuracy,
  DateRangeValidationError,
  isValidAssessedAttempt,
  isWithinDateRange,
  parseDateRangeFilter,
  roundOneDecimal,
  toPracticeAttemptDto,
} from './analytics.ts';
import {
  buildClassProgressReport,
  buildIndividualStudentReport,
} from './reportBuilder.ts';
import {
  renderClassProgressReportPdf,
  renderIndividualStudentReportPdf,
} from './reportPdf.ts';
import type {
  ReportClassOptionDto,
  ReportSupplementalData,
} from './reportTypes.ts';
import type { ProgressRepository, StudentProgressDataset } from './repository.ts';
import type {
  AllProgressOverviewResponseDto,
  AssessmentStatus,
  ClassProgressSummaryDto,
  DateRangeFilter,
  PaginatedAttemptsResponseDto,
  RawStudentRecord,
  StudentAnalyticsResponseDto,
  StudentAssessmentsResponseDto,
  StudentProgressResponseDto,
  StudentProgressRowDto,
} from './types.ts';

interface AuthenticatedProgressRequest extends Request {
  auth?: {
    sub: string;
    role: UserRole;
    name: string;
    exp: number;
  };
}

export interface ProgressRouterDeps {
  repo: ProgressRepository;
  requireAuth: (allowedRoles?: UserRole[]) => RequestHandler;
  now?: () => Date;
}

const VALID_ASSESSMENT_STATUS_FILTERS: ReadonlySet<string> = new Set([
  'Pending Assessment',
  'Assessed',
  'Inconclusive',
  'Failed',
  'Not Assessed',
]);

let cachedDemoWav: Buffer | null = null;

function buildDemoPronunciationWav(): Buffer {
  if (cachedDemoWav) return cachedDemoWav;
  const sampleRate = 16000;
  const durationSec = 1.4;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM header size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const freq = t < 0.7 ? 440 : 554.37;
    const localT = t < 0.7 ? t : t - 0.7;
    const env = Math.min(1, localT / 0.04) * Math.exp(-localT * 3.2);
    const sample = Math.sin(2 * Math.PI * freq * t) * env * 0.35;
    const intSample = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    buf.writeInt16LE(intSample, 44 + i * 2);
  }

  cachedDemoWav = buf;
  return buf;
}

export function createProgressRouter(deps: ProgressRouterDeps): Router {
  const router = Router();
  const staffOnly = deps.requireAuth(['Administrator', 'Teacher']);
  const getNow = deps.now ?? (() => new Date());

  // Development-only authorised demo audio stream for testing Assessment Details playback
  if (process.env.NODE_ENV !== 'production') {
    router.get('/demo-media/pronunciation-sample.wav', staffOnly, (_req, res) => {
      const wav = buildDemoPronunciationWav();
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wav.length));
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(wav);
    });
  }

  async function resolveAuthorizedStudent(
    req: AuthenticatedProgressRequest,
    res: Response,
  ): Promise<{ student: RawStudentRecord; dateRange: DateRangeFilter } | null> {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }

    const permitted = await deps.repo.isRolePermittedForProgress(auth.role);
    if (!permitted) {
      res.status(403).json({
        error: 'Your role does not currently have permission to view student progress reports.',
      });
      return null;
    }

    let dateRange: DateRangeFilter;
    try {
      dateRange = parseDateRangeFilter(
        {
          range: req.query.range,
          startDate: req.query.startDate,
          endDate: req.query.endDate,
        },
        getNow(),
      );
    } catch (err) {
      if (err instanceof DateRangeValidationError) {
        res.status(400).json({ error: err.message });
        return null;
      }
      throw err;
    }

    const studentParam = String(req.params.studentId ?? '').trim();
    if (!studentParam) {
      res.status(400).json({ error: 'Student ID is required.' });
      return null;
    }

    const student = await deps.repo.findStudentRecord(studentParam);
    if (!student) {
      res.status(404).json({ error: 'Student profile not found.' });
      return null;
    }

    if (auth.role === 'Teacher') {
      const assigned = await deps.repo.isTeacherAssignedToStudent(auth.sub, student);
      if (!assigned) {
        res.status(403).json({
          error: 'Access denied. Teachers can only view progress for students assigned to their classes.',
        });
        return null;
      }
    }

    return { student, dateRange };
  }

  // Helper endpoint: list authorized students for the progress selector dropdown
  router.get('/progress/students', staffOnly, async (req: AuthenticatedProgressRequest, res) => {
    try {
      const auth = req.auth!;
      const permitted = await deps.repo.isRolePermittedForProgress(auth.role);
      if (!permitted) {
        res.status(403).json({
          error: 'Your role does not currently have permission to view student progress reports.',
        });
        return;
      }
      const students = await deps.repo.listAuthorizedStudents({
        userId: auth.sub,
        role: auth.role,
      });
      res.json({ students });
    } catch (error) {
      console.error('List progress students error:', error);
      res.status(500).json({ error: 'Unable to load authorised students right now.' });
    }
  });

  // Aggregated overview of all authorised students and classes
  router.get('/progress/overview', staffOnly, async (req: AuthenticatedProgressRequest, res) => {
    try {
      const auth = req.auth!;
      const permitted = await deps.repo.isRolePermittedForProgress(auth.role);
      if (!permitted) {
        res.status(403).json({
          error: 'Your role does not currently have permission to view student progress reports.',
        });
        return;
      }

      let dateRange: DateRangeFilter;
      try {
        dateRange = parseDateRangeFilter(
          {
            range: req.query.range,
            startDate: req.query.startDate,
            endDate: req.query.endDate,
          },
          getNow(),
        );
      } catch (err) {
        if (err instanceof DateRangeValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        throw err;
      }

      const authorizedList = await deps.repo.listAuthorizedStudents({
        userId: auth.sub,
        role: auth.role,
      });

      const studentRows: StudentProgressRowDto[] = [];
      const classAccBuckets = new Map<
        string,
        {
          classId: string;
          classCode: string;
          name: string;
          teacherName: string | null;
          studentCount: number;
          assignedSum: number;
          completedSum: number;
          attemptsSum: number;
          validScoreSum: number;
          validScoreCount: number;
        }
      >();

      let overallAssigned = 0;
      let overallCompleted = 0;
      let overallAttempts = 0;
      let overallValidScoreSum = 0;
      let overallValidScoreCount = 0;
      let overallStars = 0;

      for (const item of authorizedList) {
        const rawStudent = await deps.repo.findStudentRecord(item.id);
        if (!rawStudent) continue;

        const dataset = await deps.repo.loadStudentProgressDataset(rawStudent, dateRange);
        const allSynced = dataset.attempts.filter((a) => a.isSynced);
        const periodSynced = allSynced.filter((a) =>
          isWithinDateRange(a.attemptedAt, dateRange),
        );

        const completion = buildActivityCompletionOverview({
          assignedActivities: dataset.assignedActivities,
          progressRecords: dataset.progressRecords,
          allSyncedAttempts: allSynced,
          periodAttempts: periodSynced,
        });

        const validPeriod = periodSynced.filter(isValidAssessedAttempt);
        const validSum = validPeriod.reduce((acc, a) => acc + a.accuracyScore, 0);
        const { average: stuAvg, validCount: stuValidCount } =
          computeAverageAccuracy(periodSynced);

        studentRows.push({
          id: rawStudent.id,
          studentId: rawStudent.studentId,
          name: rawStudent.name,
          avatar: rawStudent.avatar,
          classId: item.classId,
          className: item.className,
          classCode: item.classCode,
          learningLevel: rawStudent.learningLevel ?? item.learningLevel,
          assignedActivities: completion.totalAssigned,
          completedActivities: completion.completed,
          completionRatePct: completion.completionRatePct,
          totalPracticeAttempts: periodSynced.length,
          averageAccuracy: stuAvg,
          validAssessmentCount: stuValidCount,
          totalStars: rawStudent.stars,
          badgesCount: rawStudent.badges.length,
        });

        overallAssigned += completion.totalAssigned;
        overallCompleted += completion.completed;
        overallAttempts += periodSynced.length;
        overallValidScoreSum += validSum;
        overallValidScoreCount += stuValidCount;
        overallStars += rawStudent.stars;

        const classKey = item.classId || 'unassigned';
        let bucket = classAccBuckets.get(classKey);
        if (!bucket) {
          bucket = {
            classId: classKey,
            classCode: item.classCode || '—',
            name: item.className || 'Unassigned',
            teacherName: item.teacherName,
            studentCount: 0,
            assignedSum: 0,
            completedSum: 0,
            attemptsSum: 0,
            validScoreSum: 0,
            validScoreCount: 0,
          };
          classAccBuckets.set(classKey, bucket);
        }

        bucket.studentCount += 1;
        bucket.assignedSum += completion.totalAssigned;
        bucket.completedSum += completion.completed;
        bucket.attemptsSum += periodSynced.length;
        bucket.validScoreSum += validSum;
        bucket.validScoreCount += stuValidCount;
      }

      const classes: ClassProgressSummaryDto[] = Array.from(classAccBuckets.values()).map(
        (b) => ({
          classId: b.classId,
          classCode: b.classCode,
          name: b.name,
          teacherName: b.teacherName,
          studentCount: b.studentCount,
          completionRatePct:
            b.assignedSum > 0
              ? roundOneDecimal((b.completedSum / b.assignedSum) * 100)
              : null,
          totalAttempts: b.attemptsSum,
          averageAccuracy:
            b.validScoreCount > 0
              ? roundOneDecimal(b.validScoreSum / b.validScoreCount)
              : null,
          validAssessmentCount: b.validScoreCount,
        }),
      );

      const body: AllProgressOverviewResponseDto = {
        dateRange: {
          preset: dateRange.preset,
          startIso: dateRange.startIso,
          endIso: dateRange.endIso,
          label: dateRange.label,
        },
        overall: {
          totalStudents: studentRows.length,
          totalClasses: classes.length,
          completionRatePct:
            overallAssigned > 0
              ? roundOneDecimal((overallCompleted / overallAssigned) * 100)
              : null,
          totalAttempts: overallAttempts,
          averageAccuracy:
            overallValidScoreCount > 0
              ? roundOneDecimal(overallValidScoreSum / overallValidScoreCount)
              : null,
          validAssessmentCount: overallValidScoreCount,
          totalStars: overallStars,
        },
        classes,
        students: studentRows,
      };

      res.json(body);
    } catch (error) {
      console.error('Get progress overview error:', error);
      res.status(500).json({ error: 'Unable to load progress overview right now.' });
    }
  });

  // 10.1 Retrieve Student Progress: GET /api/students/:studentId/progress
  router.get(
    '/students/:studentId/progress',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const resolved = await resolveAuthorizedStudent(req, res);
        if (!resolved) return;

        const dataset = await deps.repo.loadStudentProgressDataset(
          resolved.student,
          resolved.dateRange,
        );

        // Rule 6.3 & 12.3: Only synced attempts appear in server-side teacher reports
        const allSyncedAttempts = dataset.attempts.filter((a) => a.isSynced);
        const periodAttempts = allSyncedAttempts.filter((a) =>
          isWithinDateRange(a.attemptedAt, resolved.dateRange),
        );

        const profileDto = buildStudentProfileSummary({
          student: dataset.student,
          classroom: dataset.classroom,
          teacher: dataset.teacher,
          assignedActivities: dataset.assignedActivities,
        });

        const activityCompletion = buildActivityCompletionOverview({
          assignedActivities: dataset.assignedActivities,
          progressRecords: dataset.progressRecords,
          allSyncedAttempts,
          periodAttempts,
        });

        const summary = buildLearningProgressSummary({
          activityCompletion,
          periodAttempts,
          rewards: dataset.rewards,
        });

        const activityTitleMap = new Map(
          dataset.assignedActivities.map((a) => [a.id, a.title]),
        );
        const rewardsDetail = buildRewardsDetail({
          periodAttempts,
          rewards: dataset.rewards,
          activityTitleMap,
        });

        const body: StudentProgressResponseDto = {
          dateRange: {
            preset: resolved.dateRange.preset,
            startIso: resolved.dateRange.startIso,
            endIso: resolved.dateRange.endIso,
            label: resolved.dateRange.label,
          },
          student: profileDto,
          summary,
          activityCompletion,
          rewardsDetail,
        };

        res.json(body);
      } catch (error) {
        console.error('Get student progress error:', error);
        res.status(500).json({ error: 'Unable to retrieve student progress data.' });
      }
    },
  );

  // 10.2 Retrieve Practice Attempts: GET /api/students/:studentId/attempts
  router.get(
    '/students/:studentId/attempts',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const resolved = await resolveAuthorizedStudent(req, res);
        if (!resolved) return;

        const dataset = await deps.repo.loadStudentProgressDataset(
          resolved.student,
          resolved.dateRange,
        );

        const activityTitleMap = new Map(
          dataset.assignedActivities.map((a) => [a.id, a.title]),
        );

        const statusQuery =
          typeof req.query.status === 'string' ? req.query.status.trim() : '';
        const wordSearch =
          typeof req.query.search === 'string'
            ? req.query.search.trim().toLowerCase()
            : typeof req.query.word === 'string'
              ? req.query.word.trim().toLowerCase()
              : '';
        const sortOrder =
          typeof req.query.sort === 'string' && req.query.sort.toLowerCase() === 'oldest'
            ? 'oldest'
            : 'newest';
        const viewAll =
          req.query.viewAll === 'true' ||
          req.query.all === 'true';

        const pageRaw = Number(req.query.page);
        const pageSizeRaw = Number(req.query.pageSize);
        const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
        const pageSize =
          Number.isInteger(pageSizeRaw) && pageSizeRaw >= 1
            ? Math.min(100, pageSizeRaw)
            : 10;

        // Filter synced attempts by date range, assessment status, and target word search
        let filtered = dataset.attempts
          .filter((a) => a.isSynced)
          .filter((a) => isWithinDateRange(a.attemptedAt, resolved.dateRange));

        if (statusQuery && statusQuery.toLowerCase() !== 'all') {
          const matchedStatus = Array.from(VALID_ASSESSMENT_STATUS_FILTERS).find(
            (s) => s.toLowerCase() === statusQuery.toLowerCase(),
          ) as AssessmentStatus | undefined;

          if (!matchedStatus) {
            res.status(400).json({
              error: `Invalid assessment status filter "${statusQuery}".`,
            });
            return;
          }
          filtered = filtered.filter((a) => a.assessmentStatus === matchedStatus);
        }

        if (wordSearch) {
          filtered = filtered.filter((a) => {
            const actTitle = a.activityName || activityTitleMap.get(a.activityId) || '';
            return (
              a.targetWord.toLowerCase().includes(wordSearch) ||
              actTitle.toLowerCase().includes(wordSearch)
            );
          });
        }

        filtered.sort((a, b) =>
          sortOrder === 'oldest'
            ? a.attemptedAt.getTime() - b.attemptedAt.getTime()
            : b.attemptedAt.getTime() - a.attemptedAt.getTime(),
        );

        const totalItems = filtered.length;
        const totalPages = viewAll
          ? 1
          : Math.max(1, Math.ceil(totalItems / pageSize));
        const safePage = viewAll ? 1 : Math.min(page, totalPages);

        const sliced = viewAll
          ? filtered
          : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

        const body: PaginatedAttemptsResponseDto = {
          dateRange: {
            preset: resolved.dateRange.preset,
            startIso: resolved.dateRange.startIso,
            endIso: resolved.dateRange.endIso,
            label: resolved.dateRange.label,
          },
          items: sliced.map((a) =>
            toPracticeAttemptDto(a, dataset.student.name, activityTitleMap),
          ),
          totalItems,
          page: safePage,
          pageSize: viewAll ? Math.max(1, totalItems) : pageSize,
          totalPages,
          viewAll,
        };

        res.json(body);
      } catch (error) {
        console.error('Get student attempts error:', error);
        res.status(500).json({ error: 'Unable to retrieve practice attempts.' });
      }
    },
  );

  // 10.3 Retrieve Assessment History: GET /api/students/:studentId/assessments
  router.get(
    '/students/:studentId/assessments',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const resolved = await resolveAuthorizedStudent(req, res);
        if (!resolved) return;

        const dataset = await deps.repo.loadStudentProgressDataset(
          resolved.student,
          resolved.dateRange,
        );
        const activityTitleMap = new Map(
          dataset.assignedActivities.map((a) => [a.id, a.title]),
        );

        const attemptIdFilter =
          typeof req.query.attemptId === 'string' ? req.query.attemptId.trim() : '';

        let periodSynced = dataset.attempts
          .filter((a) => a.isSynced)
          .filter((a) => isWithinDateRange(a.attemptedAt, resolved.dateRange));

        if (attemptIdFilter) {
          periodSynced = periodSynced.filter((a) => a.id === attemptIdFilter);
        }

        periodSynced.sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime());

        const { average, validCount } = computeAverageAccuracy(periodSynced);

        const body: StudentAssessmentsResponseDto = {
          dateRange: {
            preset: resolved.dateRange.preset,
            startIso: resolved.dateRange.startIso,
            endIso: resolved.dateRange.endIso,
            label: resolved.dateRange.label,
          },
          studentId: dataset.student.id,
          studentName: dataset.student.name,
          validAssessmentCount: validCount,
          averageAccuracy: average,
          assessments: periodSynced.map((a) =>
            toPracticeAttemptDto(a, dataset.student.name, activityTitleMap),
          ),
        };

        res.json(body);
      } catch (error) {
        console.error('Get student assessments error:', error);
        res.status(500).json({ error: 'Unable to retrieve assessment history.' });
      }
    },
  );

  // 10.4 Retrieve Learning Analytics: GET /api/students/:studentId/analytics
  router.get(
    '/students/:studentId/analytics',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const resolved = await resolveAuthorizedStudent(req, res);
        if (!resolved) return;

        const dataset = await deps.repo.loadStudentProgressDataset(
          resolved.student,
          resolved.dateRange,
        );

        const activityTitleMap = new Map(
          dataset.assignedActivities.map((a) => [a.id, a.title]),
        );

        const allSyncedAttempts = dataset.attempts.filter((a) => a.isSynced);
        const periodAttempts = allSyncedAttempts.filter((a) =>
          isWithinDateRange(a.attemptedAt, resolved.dateRange),
        );

        const activityCompletion = buildActivityCompletionOverview({
          assignedActivities: dataset.assignedActivities,
          progressRecords: dataset.progressRecords,
          allSyncedAttempts,
          periodAttempts,
        });

        const accuracyTrend = buildAccuracyTrend(periodAttempts, activityTitleMap);
        const targetWordPerformance = buildTargetWordPerformance(
          periodAttempts,
          dataset.assignedActivities,
        );
        const phonemePerformance = buildPhonemePerformance(periodAttempts);
        const engagementStats = buildEngagementStatistics({
          periodAttempts,
          activityCompletion,
          rewards: dataset.rewards,
        });
        const improvementIndicators = buildImprovementIndicators({
          targetWords: targetWordPerformance,
          activityCompletion,
          now: getNow(),
        });

        const body: StudentAnalyticsResponseDto = {
          dateRange: {
            preset: resolved.dateRange.preset,
            startIso: resolved.dateRange.startIso,
            endIso: resolved.dateRange.endIso,
            label: resolved.dateRange.label,
          },
          accuracyTrend,
          targetWordPerformance,
          phonemePerformance,
          activityCompletion,
          engagementStats,
          improvementIndicators,
        };

        res.json(body);
      } catch (error) {
        console.error('Get student analytics error:', error);
        res.status(500).json({ error: 'Unable to retrieve learning analytics.' });
      }
    },
  );

  // ============================================================
  // REPORT GENERATION & PDF EXPORT ENDPOINTS
  // ============================================================

  function sanitizeFilenameSlug(value: string): string {
    const slug = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'report';
  }

  async function loadSupplementalWithFallback(caller: {
    userId: string;
    role: UserRole;
  }): Promise<ReportSupplementalData> {
    if (deps.repo.loadReportSupplementalData) {
      return deps.repo.loadReportSupplementalData(caller);
    }

    // Fallback when running against minimal unit-test repository mocks
    const students = await deps.repo.listAuthorizedStudents(caller);
    const classMap = new Map<string, ReportClassOptionDto>();
    for (const stu of students) {
      if (!stu.classId) continue;
      const existing = classMap.get(stu.classId);
      if (existing) {
        existing.studentCount += 1;
      } else {
        classMap.set(stu.classId, {
          classId: stu.classId,
          classCode: stu.classCode,
          name: stu.className,
          teacherName: stu.teacherName,
          studentCount: 1,
        });
      }
    }

    return {
      authorizedClasses: Array.from(classMap.values()),
      availableActivities: [],
      referenceMediaByWord: {},
      existingPlanGoals: [],
      capabilities: {
        lessonPlansAvailable: false,
        lessonActivitiesAvailable: false,
      },
    };
  }

  async function resolveClassReportPayload(
    req: AuthenticatedProgressRequest,
    res: Response,
    overrides?: { teacherRemarks?: string; plannedActions?: string },
  ) {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }

    const permitted = await deps.repo.isRolePermittedForProgress(auth.role);
    if (!permitted) {
      res.status(403).json({
        error: 'Your role does not currently have permission to generate progress reports.',
      });
      return null;
    }

    let dateRange: DateRangeFilter;
    try {
      dateRange = parseDateRangeFilter(
        {
          range: req.query.range ?? req.body?.range,
          startDate: req.query.startDate ?? req.body?.startDate,
          endDate: req.query.endDate ?? req.body?.endDate,
        },
        getNow(),
      );
    } catch (err) {
      if (err instanceof DateRangeValidationError) {
        res.status(400).json({ error: err.message });
        return null;
      }
      throw err;
    }

    const classParam = String(req.params.classId ?? '').trim();
    if (!classParam) {
      res.status(400).json({ error: 'Class ID is required.' });
      return null;
    }

    const caller = { userId: auth.sub, role: auth.role };
    const [supplemental, authorizedStudents] = await Promise.all([
      loadSupplementalWithFallback(caller),
      deps.repo.listAuthorizedStudents(caller),
    ]);

    const matchedClass = supplemental.authorizedClasses.find(
      (c) =>
        c.classId === classParam ||
        (Boolean(c.classCode) && c.classCode.toLowerCase() === classParam.toLowerCase()),
    );

    if (!matchedClass) {
      if (auth.role === 'Teacher') {
        const allowed = await deps.repo.getTeacherAllowedClassIds(auth.sub);
        if (!allowed.has(classParam)) {
          res.status(403).json({
            error: 'Access denied. Teachers can only generate reports for classes assigned to them.',
          });
          return null;
        }
      }
      res.status(404).json({ error: 'Class not found.' });
      return null;
    }

    if (auth.role === 'Teacher') {
      const allowed = await deps.repo.getTeacherAllowedClassIds(auth.sub);
      if (!allowed.has(matchedClass.classId)) {
        res.status(403).json({
          error: 'Access denied. Teachers can only generate reports for classes assigned to them.',
        });
        return null;
      }
    }

    const classStudents = authorizedStudents.filter(
      (stu) => stu.classId === matchedClass.classId,
    );
    const studentDatasets: StudentProgressDataset[] = [];
    for (const item of classStudents) {
      const rawStu = await deps.repo.findStudentRecord(item.id);
      if (!rawStu) continue;
      const ds = await deps.repo.loadStudentProgressDataset(rawStu, dateRange);
      studentDatasets.push(ds);
    }

    const report = buildClassProgressReport({
      classInfo: {
        classId: matchedClass.classId,
        classCode: matchedClass.classCode,
        className: matchedClass.name,
        teacherName:
          matchedClass.teacherName ??
          (auth.role === 'Teacher' ? auth.name : 'Unassigned Teacher'),
      },
      studentDatasets,
      dateRange,
      supplemental,
      teacherRemarks: overrides?.teacherRemarks ?? '',
      plannedActions: overrides?.plannedActions ?? '',
      generatedAt: getNow(),
    });

    return report;
  }

  async function resolveIndividualReportPayload(
    req: AuthenticatedProgressRequest,
    res: Response,
    overrides?: { teacherRemarks?: string },
  ) {
    // Allow POST PDF requests to pass date range in body or query
    if (req.body && typeof req.body === 'object') {
      if (req.query.range === undefined && typeof req.body.range === 'string') {
        req.query.range = req.body.range;
      }
      if (req.query.startDate === undefined && typeof req.body.startDate === 'string') {
        req.query.startDate = req.body.startDate;
      }
      if (req.query.endDate === undefined && typeof req.body.endDate === 'string') {
        req.query.endDate = req.body.endDate;
      }
    }

    const resolved = await resolveAuthorizedStudent(req, res);
    if (!resolved) return null;

    const auth = req.auth!;
    const [dataset, supplemental] = await Promise.all([
      deps.repo.loadStudentProgressDataset(resolved.student, resolved.dateRange),
      loadSupplementalWithFallback({ userId: auth.sub, role: auth.role }),
    ]);

    return buildIndividualStudentReport({
      dataset,
      dateRange: resolved.dateRange,
      supplemental,
      teacherRemarksOverride: overrides?.teacherRemarks,
      generatedAt: getNow(),
    });
  }

  // List authorised classes for the Report Generator selector
  router.get(
    '/progress/reports/classes',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const auth = req.auth!;
        const permitted = await deps.repo.isRolePermittedForProgress(auth.role);
        if (!permitted) {
          res.status(403).json({
            error: 'Your role does not currently have permission to view progress reports.',
          });
          return;
        }
        const supplemental = await loadSupplementalWithFallback({
          userId: auth.sub,
          role: auth.role,
        });
        res.json({
          classes: supplemental.authorizedClasses,
          capabilities: supplemental.capabilities,
        });
      } catch (error) {
        console.error('List report classes error:', error);
        res.status(500).json({ error: 'Unable to load authorised classes right now.' });
      }
    },
  );

  // Generate Class Learning Progress Report JSON
  router.get(
    '/progress/reports/class/:classId',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const teacherRemarks =
          typeof req.query.teacherRemarks === 'string' ? req.query.teacherRemarks : undefined;
        const plannedActions =
          typeof req.query.plannedActions === 'string' ? req.query.plannedActions : undefined;

        const report = await resolveClassReportPayload(req, res, {
          teacherRemarks,
          plannedActions,
        });
        if (!report) return;
        res.json(report);
      } catch (error) {
        console.error('Generate class report error:', error);
        res.status(500).json({ error: 'Unable to generate class progress report.' });
      }
    },
  );

  // Export Class Learning Progress Report PDF (supports both POST with remarks and GET)
  const handleClassReportPdf = async (req: AuthenticatedProgressRequest, res: Response) => {
    try {
      const teacherRemarks =
        typeof req.body?.teacherRemarks === 'string'
          ? req.body.teacherRemarks
          : typeof req.query.teacherRemarks === 'string'
            ? req.query.teacherRemarks
            : undefined;
      const plannedActions =
        typeof req.body?.plannedActions === 'string'
          ? req.body.plannedActions
          : typeof req.query.plannedActions === 'string'
            ? req.query.plannedActions
            : undefined;

      const report = await resolveClassReportPayload(req, res, {
        teacherRemarks,
        plannedActions,
      });
      if (!report) return;

      const pdfBuffer = await renderClassProgressReportPdf(report);
      const filename = `speaksteps-class-report-${sanitizeFilenameSlug(
        report.classSummary.classCode || report.classSummary.className,
      )}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (error) {
      console.error('Export class report PDF error:', error);
      res.status(500).json({ error: 'Unable to export class progress report PDF.' });
    }
  };

  router.post('/progress/reports/class/:classId/pdf', staffOnly, handleClassReportPdf);
  router.get('/progress/reports/class/:classId/pdf', staffOnly, handleClassReportPdf);

  // Generate Individual Student Learning Progress Report JSON
  router.get(
    '/progress/reports/student/:studentId',
    staffOnly,
    async (req: AuthenticatedProgressRequest, res) => {
      try {
        const teacherRemarks =
          typeof req.query.teacherRemarks === 'string' ? req.query.teacherRemarks : undefined;
        const report = await resolveIndividualReportPayload(req, res, { teacherRemarks });
        if (!report) return;
        res.json(report);
      } catch (error) {
        console.error('Generate individual student report error:', error);
        res.status(500).json({ error: 'Unable to generate individual student report.' });
      }
    },
  );

  // Export Individual Student Learning Progress Report PDF (supports both POST with remarks and GET)
  const handleIndividualReportPdf = async (req: AuthenticatedProgressRequest, res: Response) => {
    try {
      const teacherRemarks =
        typeof req.body?.teacherRemarks === 'string'
          ? req.body.teacherRemarks
          : typeof req.query.teacherRemarks === 'string'
            ? req.query.teacherRemarks
            : undefined;

      const report = await resolveIndividualReportPayload(req, res, { teacherRemarks });
      if (!report) return;

      const pdfBuffer = await renderIndividualStudentReportPdf(report);
      const filename = `speaksteps-student-report-${sanitizeFilenameSlug(
        report.studentSummary.studentCode || report.studentSummary.studentName,
      )}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (error) {
      console.error('Export individual student report PDF error:', error);
      res.status(500).json({ error: 'Unable to export individual student report PDF.' });
    }
  };

  router.post('/progress/reports/student/:studentId/pdf', staffOnly, handleIndividualReportPdf);
  router.get('/progress/reports/student/:studentId/pdf', staffOnly, handleIndividualReportPdf);

  return router;
}
