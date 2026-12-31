import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { resolveLearningLevel } from './analytics.ts';
import { classifyPronunciationStatus } from './reportBuilder.ts';
import {
  renderClassProgressReportPdf,
  renderIndividualStudentReportPdf,
  toWinAnsiSafeText,
} from './reportPdf.ts';
import type {
  ClassProgressReportDto,
  IndividualStudentReportDto,
  ReportSupplementalData,
} from './reportTypes.ts';
import { createPrismaProgressRepository } from './repository.ts';
import type { ProgressRepository, StudentProgressDataset } from './repository.ts';
import { createProgressRouter } from './routes.ts';
import type {
  AuthorizedStudentListItem,
  RawAssignedActivity,
  RawAttemptRecord,
  RawClassRecord,
  RawStudentRecord,
  RawTeacherRecord,
} from './types.ts';

const FIXED_NOW = new Date('2026-12-25T12:00:00.000Z');

const ADMIN_ID = crypto.randomUUID();
const TEACHER_A_ID = crypto.randomUUID();
const TEACHER_B_ID = crypto.randomUUID();

const STU_ZARA_ID = crypto.randomUUID();
const STU_ADAM_ID = crypto.randomUUID();
const STU_NO_AI_ID = crypto.randomUUID();
const STU_OTHER_CLASS_ID = crypto.randomUUID();

const CLASS_A: RawClassRecord = {
  id: 'cls-alpha',
  classCode: 'PPDK-A1',
  name: 'Sunshine Room',
  teacherId: TEACHER_A_ID,
};

const CLASS_B: RawClassRecord = {
  id: 'cls-beta',
  classCode: 'PPDK-B1',
  name: 'Rainbow Room',
  teacherId: TEACHER_B_ID,
};

const TEACHER_A: RawTeacherRecord = {
  id: TEACHER_A_ID,
  name: 'Cikgu Farah',
  email: 'farah@usm.my',
  assignedClassIds: [CLASS_A.id],
};

function makeStudent(
  overrides: Partial<RawStudentRecord> & { id: string; studentId: string; name: string },
): RawStudentRecord {
  return {
    avatar: 'amina',
    classId: CLASS_A.id,
    stars: 10,
    badges: ['First Word'],
    dailyGoalWords: 5,
    wordsCompletedToday: 2,
    teacherNotes: 'Responds well to slow visual mouth-shape modelling.',
    learningLevel: 'Beginner',
    learningGoals: ['Produce clear /θ/ and /ʃ/ sounds in single words'],
    lastAccessedAt: FIXED_NOW,
    preferences: {
      textSize: 'Large (Recommended)',
      audioSpeed: 'Slow & Clear (0.85x)',
      soundEnabled: true,
      highContrast: false,
      reducedMotion: true,
    },
    ...overrides,
  };
}

const ASSIGNED_ACTIVITIES: RawAssignedActivity[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    title: 'Dental Fricative /θ/ Words',
    category: 'WORD',
    activityType: 'WORD',
    difficultyLevel: 'BEGINNER',
    targetWords: [
      { word: 'three', phonemes: ['/θ/', '/r/', '/iː/'] },
      { word: 'bath', phonemes: ['/b/', '/æ/', '/θ/'] },
    ],
    createdAt: new Date('2026-11-01T08:00:00.000Z'),
  },
  {
    id: 'act-legacy-ship',
    title: 'ship',
    category: 'Initial Consonants',
    activityType: 'WORD',
    difficultyLevel: null,
    targetWords: [{ word: 'ship', phonemes: ['/ʃ/', '/ɪ/', '/p/'] }],
    createdAt: new Date('2026-11-02T08:00:00.000Z'),
  },
];

let supplementalEnabled = true;
let lessonTablesPushed = true;
const studentsMap = new Map<string, RawStudentRecord>();
const datasetsMap = new Map<string, StudentProgressDataset>();

function buildFakeRepo(): ProgressRepository {
  return {
    async isRolePermittedForProgress(role) {
      return role === 'Administrator' || role === 'Teacher';
    },
    async getTeacherAllowedClassIds(teacherUserId) {
      if (teacherUserId === TEACHER_A_ID) return new Set([CLASS_A.id]);
      if (teacherUserId === TEACHER_B_ID) return new Set([CLASS_B.id]);
      return new Set();
    },
    async listAuthorizedStudents(caller) {
      const all = Array.from(studentsMap.values());
      const visible =
        caller.role === 'Administrator'
          ? all
          : all.filter((s) =>
              caller.userId === TEACHER_A_ID
                ? s.classId === CLASS_A.id
                : caller.userId === TEACHER_B_ID
                  ? s.classId === CLASS_B.id
                  : false,
            );

      return visible.map<AuthorizedStudentListItem>((s) => ({
        id: s.id,
        studentId: s.studentId,
        name: s.name,
        avatar: s.avatar,
        classId: s.classId,
        className: s.classId === CLASS_A.id ? CLASS_A.name : CLASS_B.name,
        classCode: s.classId === CLASS_A.id ? CLASS_A.classCode : CLASS_B.classCode,
        teacherName: s.classId === CLASS_A.id ? TEACHER_A.name : 'Cikgu Amir',
        learningLevel: s.learningLevel,
      }));
    },
    async findStudentRecord(idOrCode) {
      if (studentsMap.has(idOrCode)) return studentsMap.get(idOrCode)!;
      for (const s of studentsMap.values()) {
        if (s.studentId.toLowerCase() === idOrCode.toLowerCase()) return s;
      }
      return null;
    },
    async isTeacherAssignedToStudent(teacherUserId, student) {
      const allowed = await this.getTeacherAllowedClassIds(teacherUserId);
      return Boolean(student.classId) && allowed.has(student.classId);
    },
    async loadStudentProgressDataset(student) {
      return (
        datasetsMap.get(student.id) ?? {
          student,
          classroom: student.classId === CLASS_A.id ? CLASS_A : CLASS_B,
          teacher: student.classId === CLASS_A.id ? TEACHER_A : null,
          assignedActivities: ASSIGNED_ACTIVITIES,
          progressRecords: [],
          attempts: [],
          rewards: { totalStars: student.stars, badges: student.badges },
        }
      );
    },
    async loadReportSupplementalData(caller): Promise<ReportSupplementalData> {
      const allClasses = [
        {
          classId: CLASS_A.id,
          classCode: CLASS_A.classCode,
          name: CLASS_A.name,
          teacherName: TEACHER_A.name,
          studentCount: 3,
        },
        {
          classId: CLASS_B.id,
          classCode: CLASS_B.classCode,
          name: CLASS_B.name,
          teacherName: 'Cikgu Amir',
          studentCount: 1,
        },
      ];
      const allowed =
        caller.role === 'Teacher'
          ? await this.getTeacherAllowedClassIds(caller.userId)
          : null;

      if (!supplementalEnabled) {
        return {
          authorizedClasses: allClasses.filter((c) =>
            allowed ? allowed.has(c.classId) : true,
          ),
          availableActivities: [],
          referenceMediaByWord: {},
          existingPlanGoals: [],
          capabilities: {
            lessonPlansAvailable: false,
            lessonActivitiesAvailable: false,
          },
        };
      }

      return {
        authorizedClasses: allClasses.filter((c) =>
          allowed ? allowed.has(c.classId) : true,
        ),
        availableActivities: [
          {
            id: '11111111-1111-4111-8111-111111111101',
            title: 'Dental Fricative /θ/ Words',
            source: 'lesson_activity',
            activityType: 'WORD',
            category: 'WORD',
            targetWords: ['three', 'bath'],
            targetPhonemes: ['/θ/', '/r/', '/iː/', '/b/', '/æ/'],
          },
          {
            id: 'act-legacy-ship',
            title: 'ship',
            source: 'learning_activity',
            activityType: 'WORD',
            category: 'Initial Consonants',
            targetWords: ['ship'],
            targetPhonemes: ['/ʃ/', '/ɪ/', '/p/'],
          },
        ],
        referenceMediaByWord: {
          three: {
            targetWord: 'three',
            phonemes: ['/θ/', '/r/', '/iː/'],
            referenceAudioUrl: 'https://example.supabase.co/storage/v1/object/public/pronunciation-media/three.mp3',
            activityType: 'WORD',
          },
        },
        existingPlanGoals: lessonTablesPushed
          ? [
              {
                planId: '22222222-2222-4222-8222-222222222201',
                title: 'Week 4 Fricative Focus',
                goals: 'Strengthen /θ/ and /ʃ/ onset clarity',
                activityIds: ['11111111-1111-4111-8111-111111111101'],
                targetStudentIds: [STU_ZARA_ID],
                targetClassIds: [CLASS_A.id],
              },
            ]
          : [],
        capabilities: {
          lessonPlansAvailable: lessonTablesPushed,
          lessonActivitiesAvailable: lessonTablesPushed,
        },
      };
    },
  };
}

function fakeRequireAuth(allowedRoles?: UserRole[]): RequestHandler {
  return (req, res, next) => {
    const header = req.headers['x-test-auth'];
    if (typeof header !== 'string') {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const [sub, role] = header.split(':') as [string, UserRole];
    if (allowedRoles && !allowedRoles.includes(role)) {
      res.status(403).json({ error: 'Forbidden role.' });
      return;
    }
    (
      req as unknown as {
        auth: { sub: string; role: UserRole; name: string; exp: number };
      }
    ).auth = {
      sub,
      role,
      name: role === 'Teacher' ? 'Cikgu Farah' : 'Admin User',
      exp: Date.now() + 60_000,
    };
    next();
  };
}

function makeAttempt(
  overrides: Partial<RawAttemptRecord> & {
    id: string;
    studentId: string;
    targetWord: string;
    attemptedAt: Date;
  },
): RawAttemptRecord {
  return {
    activityId: ASSIGNED_ACTIVITIES[0]!.id,
    activityName: ASSIGNED_ACTIVITIES[0]!.title,
    targetPhonemes: ['/θ/', '/r/', '/iː/'],
    attemptStatus: 'Submitted',
    assessmentStatus: 'Assessed',
    accuracyScore: 80,
    wordLevelAccuracy: null,
    phonemeLevelAccuracy: null,
    feedback: 'Clear attempt!',
    encouragementTip: 'Place tongue gently between teeth for /θ/.',
    aiProvider: 'azure-speech',
    audioUrl: `/api/assessments/recordings/${overrides.id}`,
    durationSeconds: 3,
    starsEarned: 2,
    isSynced: true,
    ...overrides,
  };
}

let baseUrl = '';
let server: ReturnType<express.Express['listen']>;

describe('Progress Report Generation & PDF Export Suite', () => {
  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createProgressRouter({
        repo: buildFakeRepo(),
        requireAuth: fakeRequireAuth,
        now: () => FIXED_NOW,
      }),
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    supplementalEnabled = true;
    lessonTablesPushed = true;
    studentsMap.clear();
    datasetsMap.clear();

    // Zara (alphabetically last in Class A, struggling on /θ/, strong on /ʃ/)
    const zara = makeStudent({
      id: STU_ZARA_ID,
      studentId: 'STU-201',
      name: 'Zara Lim',
      classId: CLASS_A.id,
    });
    // Adam (alphabetically first in Class A, improving on /θ/, needs focus on /ŋ/)
    const adam = makeStudent({
      id: STU_ADAM_ID,
      studentId: 'STU-202',
      name: 'Adam Iskandar',
      classId: CLASS_A.id,
    });
    // Mei (0 valid AI assessments — only Inconclusive, Failed, Not Assessed, and Pending Sync)
    const mei = makeStudent({
      id: STU_NO_AI_ID,
      studentId: 'STU-203',
      name: 'Mei Ling',
      classId: CLASS_A.id,
    });
    // Student in Class B (Teacher B's class)
    const other = makeStudent({
      id: STU_OTHER_CLASS_ID,
      studentId: 'STU-301',
      name: 'Danial Hakim',
      classId: CLASS_B.id,
    });

    for (const s of [zara, adam, mei, other]) {
      studentsMap.set(s.id, s);
    }

    datasetsMap.set(zara.id, {
      student: zara,
      classroom: CLASS_A,
      teacher: TEACHER_A,
      assignedActivities: ASSIGNED_ACTIVITIES,
      progressRecords: [
        {
          activityId: 'act-legacy-ship',
          status: 'Completed',
          completedTargetsCount: 1,
          progressPct: 100,
          completedAt: new Date('2026-12-22T10:00:00.000Z'),
          updatedAt: new Date('2026-12-22T10:00:00.000Z'),
        },
      ],
      attempts: [
        // Out-of-7d-window older attempt (40 days ago)
        makeAttempt({
          id: 'att-zara-old',
          studentId: zara.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-11-10T09:00:00.000Z'),
          accuracyScore: 35,
          phonemeLevelAccuracy: [
            { phoneme: 'θ', accuracy: 30 },
            { phoneme: 'r', accuracy: 40 },
            { phoneme: 'iː', accuracy: 75 },
          ],
        }),
        // Recent attempts inside 7d window
        makeAttempt({
          id: 'att-zara-1',
          studentId: zara.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-12-21T09:00:00.000Z'),
          accuracyScore: 48,
          phonemeLevelAccuracy: [
            { phoneme: 'θ', accuracy: 42 },
            { phoneme: 'r', accuracy: 50 },
            { phoneme: 'iː', accuracy: 82 },
          ],
        }),
        makeAttempt({
          id: 'att-zara-2',
          studentId: zara.id,
          targetWord: 'bath',
          attemptedAt: new Date('2026-12-23T09:00:00.000Z'),
          accuracyScore: 54,
          targetPhonemes: ['/b/', '/æ/', '/θ/'],
          phonemeLevelAccuracy: [
            { phoneme: 'b', accuracy: 86 },
            { phoneme: 'æ', accuracy: 84 },
            { phoneme: 'θ', accuracy: 46 },
          ],
        }),
        makeAttempt({
          id: 'att-zara-3',
          studentId: zara.id,
          activityId: 'act-legacy-ship',
          activityName: 'ship',
          targetWord: 'ship',
          targetPhonemes: ['/ʃ/', '/ɪ/', '/p/'],
          attemptedAt: new Date('2026-12-24T10:00:00.000Z'),
          accuracyScore: 91,
          phonemeLevelAccuracy: [
            { phoneme: 'ʃ', accuracy: 92 },
            { phoneme: 'ɪ', accuracy: 90 },
            { phoneme: 'p', accuracy: 91 },
          ],
        }),
      ],
      rewards: { totalStars: zara.stars, badges: zara.badges },
    });

    datasetsMap.set(adam.id, {
      student: adam,
      classroom: CLASS_A,
      teacher: TEACHER_A,
      assignedActivities: ASSIGNED_ACTIVITIES,
      progressRecords: [],
      attempts: [
        makeAttempt({
          id: 'att-adam-1',
          studentId: adam.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-12-20T09:00:00.000Z'),
          accuracyScore: 52,
          phonemeLevelAccuracy: [
            { phoneme: 'θ', accuracy: 48 },
            { phoneme: 'r', accuracy: 56 },
            { phoneme: 'iː', accuracy: 80 },
          ],
        }),
        makeAttempt({
          id: 'att-adam-2',
          studentId: adam.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-12-24T09:00:00.000Z'),
          accuracyScore: 76,
          phonemeLevelAccuracy: [
            { phoneme: 'θ', accuracy: 70 },
            { phoneme: 'r', accuracy: 74 },
            { phoneme: 'iː', accuracy: 88 },
          ],
        }),
      ],
      rewards: { totalStars: adam.stars, badges: adam.badges },
    });

    datasetsMap.set(mei.id, {
      student: mei,
      classroom: CLASS_A,
      teacher: TEACHER_A,
      assignedActivities: ASSIGNED_ACTIVITIES,
      progressRecords: [],
      attempts: [
        makeAttempt({
          id: 'att-mei-inc-1',
          studentId: mei.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-12-22T09:00:00.000Z'),
          assessmentStatus: 'Inconclusive',
          accuracyScore: null,
          phonemeLevelAccuracy: null,
        }),
        makeAttempt({
          id: 'att-mei-fail-2',
          studentId: mei.id,
          targetWord: 'bath',
          attemptedAt: new Date('2026-12-23T09:00:00.000Z'),
          attemptStatus: 'Failed',
          assessmentStatus: 'Failed',
          accuracyScore: null,
          phonemeLevelAccuracy: null,
        }),
        makeAttempt({
          id: 'att-mei-legacy',
          studentId: mei.id,
          targetWord: 'ship',
          attemptedAt: new Date('2026-12-24T08:00:00.000Z'),
          assessmentStatus: 'Not Assessed',
          accuracyScore: null,
          audioUrl: null,
        }),
        makeAttempt({
          id: 'att-mei-unsynced',
          studentId: mei.id,
          targetWord: 'three',
          attemptedAt: new Date('2026-12-24T09:00:00.000Z'),
          attemptStatus: 'Pending Sync',
          assessmentStatus: 'Pending Assessment',
          accuracyScore: null,
          isSynced: false,
        }),
      ],
      rewards: { totalStars: mei.stars, badges: mei.badges },
    });

    datasetsMap.set(other.id, {
      student: other,
      classroom: CLASS_B,
      teacher: null,
      assignedActivities: ASSIGNED_ACTIVITIES,
      progressRecords: [],
      attempts: [],
      rewards: { totalStars: other.stars, badges: other.badges },
    });
  });

  test('enforces authentication and teacher class/student RBAC across report JSON and PDF endpoints', async () => {
    // Unauthenticated -> 401
    const unauth = await fetch(`${baseUrl}/api/progress/reports/class/${CLASS_A.id}`);
    assert.equal(unauth.status, 401);

    // Student role -> 403
    const studentRole = await fetch(`${baseUrl}/api/progress/reports/class/${CLASS_A.id}`, {
      headers: { 'x-test-auth': `${STU_ZARA_ID}:Student` },
    });
    assert.equal(studentRole.status, 403);

    // Teacher A denied access to Class B JSON & PDF -> 403
    const crossClassJson = await fetch(`${baseUrl}/api/progress/reports/class/${CLASS_B.id}`, {
      headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
    });
    assert.equal(crossClassJson.status, 403);

    const crossClassPdf = await fetch(`${baseUrl}/api/progress/reports/class/${CLASS_B.id}/pdf`, {
      method: 'POST',
      headers: {
        'x-test-auth': `${TEACHER_A_ID}:Teacher`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(crossClassPdf.status, 403);

    // Teacher A denied access to Student in Class B -> 403
    const crossStu = await fetch(
      `${baseUrl}/api/progress/reports/student/${STU_OTHER_CLASS_ID}`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    assert.equal(crossStu.status, 403);

    // Administrator can access Class B -> 200
    const adminClassB = await fetch(`${baseUrl}/api/progress/reports/class/${CLASS_B.id}`, {
      headers: { 'x-test-auth': `${ADMIN_ID}:Administrator` },
    });
    assert.equal(adminClassB.status, 200);
  });

  test('strictly keeps 0-valid-assessment sounds and students as Not Yet Assessed (never Needs Focus or 0%)', async () => {
    assert.equal(classifyPronunciationStatus([]), 'Not Yet Assessed');

    const res = await fetch(`${baseUrl}/api/progress/reports/student/${STU_NO_AI_ID}`, {
      headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
    });
    assert.equal(res.status, 200);
    const report = (await res.json()) as IndividualStudentReportDto;

    // Pending Sync attempt must be excluded from server totalPracticeAttempts (3 synced: Inconclusive, Failed, Not Assessed)
    assert.equal(report.studentSummary.totalPracticeAttempts, 3);
    assert.equal(report.studentSummary.validAssessmentCount, 0);
    assert.equal(report.studentSummary.overallAccuracy, null);
    assert.equal(report.studentSummary.overallStatus, 'Not Yet Assessed');
    // Practice attempts never auto-complete activities
    assert.equal(report.studentSummary.completedActivities, 0);

    // Every skill row and word example MUST be Not Yet Assessed with null accuracy (NEVER Needs Focus or 0%)
    for (const row of [
      ...report.skillAnalysis.patternGroups,
      ...report.skillAnalysis.phonemeSkills,
    ]) {
      assert.equal(row.currentStatus, 'Not Yet Assessed');
      assert.equal(row.currentAccuracy, null);
      assert.equal(row.trend, 'Not Enough Assessment Data');
    }

    for (const ex of report.wordExamples) {
      assert.equal(ex.status, 'Not Yet Assessed');
      assert.equal(ex.latestAccuracy, null);
      assert.equal(ex.bestAccuracy, null);
    }

    // Legacy typed-text attempt without audioUrl must have studentAudioUrl = null
    const shipEx = report.wordExamples.find((w) => w.targetWord === 'ship');
    assert.ok(shipEx);
    assert.equal(shipEx.studentAudioUrl, null);
  });

  test('generates Individual Student Report with date-range filtering, phoneme analysis, context filtering, and matched recommendations', async () => {
    const res7d = await fetch(
      `${baseUrl}/api/progress/reports/student/${STU_ZARA_ID}?range=7d`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    assert.equal(res7d.status, 200);
    const report7d = (await res7d.json()) as IndividualStudentReportDto;

    // Only the 3 recent valid attempts fall inside Last 7 Days (40-day-old attempt excluded)
    assert.equal(report7d.studentSummary.totalPracticeAttempts, 3);
    assert.equal(report7d.studentSummary.validAssessmentCount, 3);
    assert.equal(report7d.studentSummary.activePracticeDays, 3);
    assert.equal(report7d.studentSummary.completedActivities, 1);

    // /θ/ average in 7d is (42 + 46)/2 = 44% -> Needs Focus; /ʃ/ is 92% -> Consistent
    const thetaSkill = report7d.skillAnalysis.phonemeSkills.find(
      (s) => s.soundOrPattern === '/θ/',
    );
    assert.ok(thetaSkill);
    assert.equal(thetaSkill.currentStatus, 'Needs Focus');
    assert.equal(thetaSkill.currentAccuracy, 44);

    const shSkill = report7d.skillAnalysis.phonemeSkills.find(
      (s) => s.soundOrPattern === '/ʃ/',
    );
    assert.ok(shSkill);
    assert.equal(shSkill.currentStatus, 'Consistent');
    assert.equal(shSkill.currentAccuracy, 92);

    // Word example "three" links both model referenceAudioUrl and child studentAudioUrl
    const threeExample = report7d.wordExamples.find((w) => w.targetWord === 'three');
    assert.ok(threeExample);
    assert.ok(threeExample.referenceAudioUrl?.includes('three.mp3'));
    assert.equal(threeExample.studentAudioUrl, '/api/assessments/recordings/att-zara-1');

    // Section D: Only "Sound in a Word" was recorded; "Sound in Isolation" and "Sound in a Short Phrase" must be omitted
    const ctxLabels = report7d.positionAndContext.pronunciationContexts.map((c) => c.label);
    assert.deepEqual(ctxLabels, ['Sound in a Word']);

    // Section F: Top recommendation targets /θ/ and reuses existing Dental Fricative /θ/ Words activity
    assert.ok(report7d.recommendedNextSteps.length >= 1);
    const topRec = report7d.recommendedNextSteps[0]!;
    assert.equal(topRec.prioritySoundOrPattern, '/θ/');
    assert.equal(
      topRec.recommendedActivity?.id,
      '11111111-1111-4111-8111-111111111101',
    );

    // Existing M3 LessonPlan goal is surfaced in studentSummary.existingLearningGoals
    assert.ok(
      report7d.studentSummary.existingLearningGoals.some((g) =>
        g.includes('Week 4 Fricative Focus'),
      ),
    );
  });

  test('shows learning levels as labels and falls back to assigned lessons when not set', async () => {
    const base = { id: STU_ADAM_ID, studentId: 'STU-X', name: 'Adam' };
    const own = makeStudent({ ...base, learningLevel: 'ADVANCED' });
    const unset = makeStudent({ ...base, learningLevel: null });
    assert.equal(resolveLearningLevel(own, ASSIGNED_ACTIVITIES), 'Advanced');
    assert.equal(resolveLearningLevel(unset, ASSIGNED_ACTIVITIES), 'Beginner');
    assert.equal(resolveLearningLevel(unset, []), null);

    const original = studentsMap.get(STU_ZARA_ID)!;
    const originalDataset = datasetsMap.get(STU_ZARA_ID);
    const student = { ...original, learningLevel: 'INTERMEDIATE' };
    studentsMap.set(STU_ZARA_ID, student);
    if (originalDataset) datasetsMap.set(STU_ZARA_ID, { ...originalDataset, student });
    const headers = { 'x-test-auth': `${TEACHER_A_ID}:Teacher` };
    const report = (await (
      await fetch(`${baseUrl}/api/progress/reports/student/${STU_ZARA_ID}?range=7d`, { headers })
    ).json()) as IndividualStudentReportDto;
    assert.equal(report.studentSummary.learningLevel, 'Intermediate');
  });

  test('reads the saved level and individual goals from the students table', async () => {
    const id = crypto.randomUUID();
    const row = {
      id,
      ...makeStudent({ id, studentId: 'STU-200', name: 'Mei' }),
      prefTextSize: 'Standard',
      prefAudioSpeed: 'Normal Pace (1.0x)',
    };
    const prisma = { student: { findUnique: async () => row } } as unknown as PrismaClient;
    const pool = {
      query: async (sql: string) =>
        sql.includes('information_schema')
          ? {
              rows: ['learningLevel', 'individualGoals'].map((column_name) => ({
                table_name: 'students',
                column_name,
              })),
            }
          : sql.includes('"individualGoals" AS goals')
            ? { rows: [{ lvl: 'BEGINNER', goals: 'Say /s/ clearly' }] }
            : { rows: [] },
    };
    const repo = createPrismaProgressRepository(
      () => prisma,
      () => pool as unknown as ReturnType<Parameters<typeof createPrismaProgressRepository>[1]>,
    );
    const student = await repo.findStudentRecord(id);
    assert.equal(student?.learningLevel, 'Beginner');
    assert.deepEqual(student?.learningGoals, ['Say /s/ clearly']);
  });

  test('generates Class Report with sound-pattern counts, common difficulties, and alphabetical non-ranked attention table', async () => {
    const res = await fetch(
      `${baseUrl}/api/progress/reports/class/${CLASS_A.id}?range=7d`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    assert.equal(res.status, 200);
    const report = (await res.json()) as ClassProgressReportDto;

    assert.equal(report.classSummary.totalStudents, 3);
    assert.equal(report.classSummary.studentsWithRecordedPractice, 3);
    assert.equal(report.classSummary.studentsWithValidAssessments, 2);
    assert.equal(report.classSummary.completedActivitiesTotal, 1);

    // Common difficulties identifies /θ/ across Zara and Adam
    const thetaDiff = report.commonDifficulties.find((d) =>
      d.soundOrPattern.includes('/θ/'),
    );
    assert.ok(thetaDiff);
    assert.equal(thetaDiff.affectedStudentCount, 2);

    // Section E: Students Requiring Attention is strictly alphabetical (Adam -> Mei -> Zara) and Mei stays Not Yet Assessed
    const names = report.studentsRequiringAttention.map((r) => r.studentName);
    const sortedNames = [...names].sort((a, b) => a.localeCompare(b));
    assert.deepEqual(names, sortedNames);

    const meiRow = report.studentsRequiringAttention.find(
      (r) => r.studentUuid === STU_NO_AI_ID,
    );
    assert.ok(meiRow);
    assert.equal(meiRow.currentStatus, 'Not Yet Assessed');
  });

  test('degrades gracefully without errors when M2/M3 lesson tables are unavailable', async () => {
    supplementalEnabled = false;
    lessonTablesPushed = false;

    const classesRes = await fetch(`${baseUrl}/api/progress/reports/classes`, {
      headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
    });
    assert.equal(classesRes.status, 200);
    const classesBody = (await classesRes.json()) as {
      classes: unknown[];
      capabilities: { lessonPlansAvailable: boolean; lessonActivitiesAvailable: boolean };
    };
    assert.equal(classesBody.capabilities.lessonPlansAvailable, false);
    assert.equal(classesBody.capabilities.lessonActivitiesAvailable, false);

    const stuRes = await fetch(
      `${baseUrl}/api/progress/reports/student/${STU_ZARA_ID}?range=7d`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    assert.equal(stuRes.status, 200);
    const stuReport = (await stuRes.json()) as IndividualStudentReportDto;
    assert.equal(stuReport.capabilities.lessonPlansAvailable, false);
    // Still matches assigned activity fallback cleanly
    assert.ok(stuReport.recommendedNextSteps[0]?.recommendedActivity);
  });

  test('exports valid PDF binaries and renders IPA symbols (/θ/, /ʃ/, /æ/, /ŋ/, /ə/, —, •) cleanly in both Unicode TTF and WinAnsi fallback modes', async () => {
    // 1. Direct WinAnsi transliteration check (Refinement #2)
    const ipaSample = 'Phonemes: /θ/ /ð/ /ʃ/ /ʒ/ /tʃ/ /dʒ/ /æ/ /ŋ/ /ə/ /iː/ — • “clear”';
    const winAnsi = toWinAnsiSafeText(ipaSample);
    assert.equal(
      winAnsi,
      'Phonemes: /th/ /dh/ /sh/ /zh/ /ch/ /jh/ /ae/ /ng/ /uh/ /ee/ - * "clear"',
    );
    for (const ch of winAnsi) {
      const code = ch.codePointAt(0) ?? 0;
      assert.ok(code >= 0x20 && code <= 0x7e, `Unexpected non-ASCII char code ${code}`);
    }

    // 2. Endpoint PDF export for Class Report & Individual Report
    const classPdfRes = await fetch(
      `${baseUrl}/api/progress/reports/class/${CLASS_A.id}/pdf`,
      {
        method: 'POST',
        headers: {
          'x-test-auth': `${TEACHER_A_ID}:Teacher`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          range: '7d',
          teacherRemarks: 'Focus on /θ/ and /ʃ/ — • small-group mirror cues.',
          plannedActions: 'Run 10-minute warm-up on three, bath, sing /ŋ/, about /ə/.',
        }),
      },
    );
    assert.equal(classPdfRes.status, 200);
    assert.match(classPdfRes.headers.get('content-type') ?? '', /application\/pdf/);
    const classPdfBuf = Buffer.from(await classPdfRes.arrayBuffer());
    assert.ok(classPdfBuf.length > 1500);
    assert.equal(classPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(classPdfBuf.toString('latin1').includes('%%EOF'));

    const stuPdfRes = await fetch(
      `${baseUrl}/api/progress/reports/student/${STU_ZARA_ID}/pdf`,
      {
        method: 'POST',
        headers: {
          'x-test-auth': `${TEACHER_A_ID}:Teacher`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          range: '7d',
          teacherRemarks: 'Practised /θ/, /ʃ/, /æ/, /ŋ/, /ə/ — • good focus today.',
        }),
      },
    );
    assert.equal(stuPdfRes.status, 200);
    assert.match(stuPdfRes.headers.get('content-type') ?? '', /application\/pdf/);
    const stuPdfBuf = Buffer.from(await stuPdfRes.arrayBuffer());
    assert.ok(stuPdfBuf.length > 1500);
    assert.equal(stuPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    // 3. Direct WinAnsi fallback PDF render test (verifies headless container safety without system TTFs)
    const stuJsonRes = await fetch(
      `${baseUrl}/api/progress/reports/student/${STU_ZARA_ID}?range=7d`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    const stuDto = (await stuJsonRes.json()) as IndividualStudentReportDto;
    stuDto.teacherRemarks.remarks = 'IPA check: /θ/ /ʃ/ /æ/ /ŋ/ /ə/ — •';
    const fallbackStudentPdf = await renderIndividualStudentReportPdf(stuDto, {
      forceWinAnsiFallback: true,
    });
    assert.equal(fallbackStudentPdf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(fallbackStudentPdf.length > 1500);

    const classJsonRes = await fetch(
      `${baseUrl}/api/progress/reports/class/${CLASS_A.id}?range=7d`,
      {
        headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
      },
    );
    const classDto = (await classJsonRes.json()) as ClassProgressReportDto;
    const fallbackClassPdf = await renderClassProgressReportPdf(classDto, {
      forceWinAnsiFallback: true,
    });
    assert.equal(fallbackClassPdf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(fallbackClassPdf.length > 1500);
  });
});
