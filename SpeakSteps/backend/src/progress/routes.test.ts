import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { ProgressRepository, StudentProgressDataset } from './repository.ts';
import { createProgressRouter } from './routes.ts';
import type {
  AuthorizedStudentListItem,
  RawActivityProgressRecord,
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

const STUDENT_1_UUID = crypto.randomUUID();
const STUDENT_2_UUID = crypto.randomUUID();
const STUDENT_EMPTY_UUID = crypto.randomUUID();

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

function makeStudent(overrides: Partial<RawStudentRecord> & { id: string; studentId: string; name: string }): RawStudentRecord {
  return {
    avatar: 'amina',
    classId: CLASS_A.id,
    stars: 12,
    badges: ['First Word', 'Brave Speaker'],
    dailyGoalWords: 5,
    wordsCompletedToday: 2,
    teacherNotes: 'Focus on initial bilabial and fricative sounds.',
    learningLevel: 'Beginner',
    learningGoals: ['Clear initial /f/ and /b/ sounds'],
    lastAccessedAt: FIXED_NOW,
    preferences: {
      textSize: 'Large (Recommended)',
      audioSpeed: 'Slow & Clear (0.85x)',
      soundEnabled: true,
      highContrast: false,
      reducedMotion: true,
      textToSpeechEnabled: true,
      preferredAudioMode: 'BOTH',
      fontScale: 1.125,
    },
    ...overrides,
  };
}

let rolePermitted = true;
const studentsMap = new Map<string, RawStudentRecord>();
const datasetsMap = new Map<string, StudentProgressDataset>();

const fakeRepo: ProgressRepository = {
  async isRolePermittedForProgress(role) {
    if (role !== 'Administrator' && role !== 'Teacher') return false;
    return rolePermitted;
  },
  async getTeacherAllowedClassIds(teacherUserId) {
    if (teacherUserId === TEACHER_A_ID) return new Set([CLASS_A.id]);
    if (teacherUserId === TEACHER_B_ID) return new Set([CLASS_B.id]);
    return new Set();
  },
  async listAuthorizedStudents(caller) {
    const all = Array.from(studentsMap.values());
    const allowed =
      caller.role === 'Administrator'
        ? all
        : all.filter((s) =>
            caller.userId === TEACHER_A_ID
              ? s.classId === CLASS_A.id
              : caller.userId === TEACHER_B_ID
                ? s.classId === CLASS_B.id
                : false,
          );
    return allowed.map<AuthorizedStudentListItem>((s) => ({
      id: s.id,
      studentId: s.studentId,
      name: s.name,
      avatar: s.avatar,
      classId: s.classId,
      className: s.classId === CLASS_A.id ? CLASS_A.name : s.classId === CLASS_B.id ? CLASS_B.name : 'Unassigned',
      classCode: s.classId === CLASS_A.id ? CLASS_A.classCode : s.classId === CLASS_B.id ? CLASS_B.classCode : '',
      teacherName: s.classId === CLASS_A.id ? TEACHER_A.name : null,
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
        classroom: student.classId === CLASS_A.id ? CLASS_A : null,
        teacher: student.classId === CLASS_A.id ? TEACHER_A : null,
        assignedActivities: [],
        progressRecords: [],
        attempts: [],
        rewards: { totalStars: student.stars, badges: student.badges },
      }
    );
  },
};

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
    (req as unknown as { auth: { sub: string; role: UserRole; name: string; exp: number } }).auth = {
      sub,
      role,
      name: 'Test User',
      exp: Date.now() + 60_000,
    };
    next();
  };
}

let baseUrl = '';
let server: ReturnType<express.Express['listen']>;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createProgressRouter({
      repo: fakeRepo,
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
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  rolePermitted = true;
  studentsMap.clear();
  datasetsMap.clear();

  const stu1 = makeStudent({ id: STUDENT_1_UUID, studentId: 'STU-001', name: 'Amina Zahra' });
  const stu2 = makeStudent({
    id: STUDENT_2_UUID,
    studentId: 'STU-002',
    name: 'Daniel Lim',
    classId: CLASS_B.id,
  });
  const stuEmpty = makeStudent({
    id: STUDENT_EMPTY_UUID,
    studentId: 'STU-003',
    name: 'Mei Ling',
    stars: 0,
    badges: [],
    dailyGoalWords: 0,
  });

  studentsMap.set(stu1.id, stu1);
  studentsMap.set(stu2.id, stu2);
  studentsMap.set(stuEmpty.id, stuEmpty);

  const activities: RawAssignedActivity[] = [
    {
      id: 'act-1',
      title: 'Fruit Words',
      category: 'Everyday Words',
      activityType: 'WORD',
      difficultyLevel: 'BEGINNER',
      targetWords: [
        { word: 'Apple', phonemes: ['/æ/', '/p/', '/əl/'] },
        { word: 'Banana', phonemes: ['/b/', '/ə/', '/n/'] },
      ],
      createdAt: new Date('2026-11-01T00:00:00Z'),
    },
    {
      id: 'act-2',
      title: 'Ocean Animals',
      category: 'Animals',
      activityType: 'WORD',
      difficultyLevel: 'BEGINNER',
      targetWords: [{ word: 'Fish', phonemes: ['/f/', '/ɪ/', '/ʃ/'] }],
      createdAt: new Date('2026-11-10T00:00:00Z'),
    },
    {
      id: 'act-3',
      title: 'Greetings',
      category: 'Daily Phrases',
      activityType: 'SENTENCE',
      difficultyLevel: 'BEGINNER',
      targetWords: [{ word: 'Hello', phonemes: ['/h/', '/ə/', '/l/', '/oʊ/'] }],
      createdAt: new Date('2026-11-15T00:00:00Z'),
    },
  ];

  // Only act-1 has an actual completion record! act-2 has practice attempts (must be In Progress, NOT Completed). act-3 has 0 attempts (Not Started).
  const progressRecords: RawActivityProgressRecord[] = [
    {
      activityId: 'act-1',
      status: 'Completed',
      completedTargetsCount: 2,
      progressPct: 100,
      completedAt: new Date('2026-12-22T10:00:00Z'),
      updatedAt: new Date('2026-12-22T10:00:00Z'),
    },
  ];

  const attempts: RawAttemptRecord[] = [
    // Valid AI assessed attempt (recent - 2 days ago)
    {
      id: 'att-valid-1',
      studentId: stu1.id,
      activityId: 'act-1',
      activityName: 'Fruit Words',
      targetWord: 'Apple',
      targetPhonemes: ['/æ/', '/p/', '/əl/'],
      attemptedAt: new Date('2026-12-23T09:00:00Z'),
      attemptStatus: 'Submitted',
      assessmentStatus: 'Assessed',
      accuracyScore: 80,
      wordLevelAccuracy: [{ word: 'Apple', accuracy: 80 }],
      phonemeLevelAccuracy: [
        { phoneme: '/æ/', accuracy: 85 },
        { phoneme: '/p/', accuracy: 75 },
      ],
      feedback: 'Clear vowel sound, keep practising /p/.',
      encouragementTip: 'Press lips gently for /p/.',
      aiProvider: 'Gemini Speech',
      audioUrl: '/api/media/rec-1.webm',
      durationSeconds: 14,
      starsEarned: 3,
      isSynced: true,
    },
    // Second valid AI assessed attempt on Apple (1 day ago) -> 90% (average 85%, improving!)
    {
      id: 'att-valid-2',
      studentId: stu1.id,
      activityId: 'act-1',
      activityName: 'Fruit Words',
      targetWord: 'Apple',
      targetPhonemes: ['/æ/', '/p/', '/əl/'],
      attemptedAt: new Date('2026-12-24T09:00:00Z'),
      attemptStatus: 'Submitted',
      assessmentStatus: 'Assessed',
      accuracyScore: 90,
      wordLevelAccuracy: [{ word: 'Apple', accuracy: 90 }],
      phonemeLevelAccuracy: null,
      feedback: 'Great improvement on Apple!',
      encouragementTip: null,
      aiProvider: 'Gemini Speech',
      audioUrl: null,
      durationSeconds: 16,
      starsEarned: 3,
      isSynced: true,
    },
    // Inconclusive attempt on Fish -> MUST NOT be counted as 0% in average!
    {
      id: 'att-inconc',
      studentId: stu1.id,
      activityId: 'act-2',
      activityName: 'Ocean Animals',
      targetWord: 'Fish',
      targetPhonemes: ['/f/', '/ɪ/', '/ʃ/'],
      attemptedAt: new Date('2026-12-24T10:00:00Z'),
      attemptStatus: 'Submitted',
      assessmentStatus: 'Inconclusive',
      accuracyScore: 0, // Even if a buggy caller stored 0 on Inconclusive, analytics must ignore & null it!
      wordLevelAccuracy: null,
      phonemeLevelAccuracy: null,
      feedback: 'Background noise detected; please try recording in a quieter space.',
      encouragementTip: null,
      aiProvider: 'Gemini Speech',
      audioUrl: '/api/media/rec-2.webm',
      durationSeconds: 10,
      starsEarned: 1,
      isSynced: true,
    },
    // Failed attempt on Fish -> MUST NOT be counted in accuracy!
    {
      id: 'att-failed',
      studentId: stu1.id,
      activityId: 'act-2',
      activityName: 'Ocean Animals',
      targetWord: 'Fish',
      targetPhonemes: ['/f/', '/ɪ/', '/ʃ/'],
      attemptedAt: new Date('2026-12-24T10:05:00Z'),
      attemptStatus: 'Submitted',
      assessmentStatus: 'Failed',
      accuracyScore: null,
      wordLevelAccuracy: null,
      phonemeLevelAccuracy: null,
      feedback: 'Assessment service timed out.',
      encouragementTip: null,
      aiProvider: null,
      audioUrl: null,
      durationSeconds: null,
      starsEarned: 0,
      isSynced: true,
    },
    // Pending Assessment attempt -> excluded from accuracy
    {
      id: 'att-pending',
      studentId: stu1.id,
      activityId: 'act-2',
      activityName: 'Ocean Animals',
      targetWord: 'Fish',
      targetPhonemes: ['/f/', '/ɪ/', '/ʃ/'],
      attemptedAt: new Date('2026-12-25T08:00:00Z'),
      attemptStatus: 'Recorded',
      assessmentStatus: 'Pending Assessment',
      accuracyScore: null,
      wordLevelAccuracy: null,
      phonemeLevelAccuracy: null,
      feedback: null,
      encouragementTip: null,
      aiProvider: null,
      audioUrl: '/api/media/rec-3.webm',
      durationSeconds: 8,
      starsEarned: 0,
      isSynced: true,
    },
    // Legacy typed-text attempt ('Not Assessed') older than 30 days (45 days ago)
    {
      id: 'att-old-legacy',
      studentId: stu1.id,
      activityId: 'act-1',
      activityName: 'Fruit Words',
      targetWord: 'Banana',
      targetPhonemes: ['/b/', '/ə/', '/n/'],
      attemptedAt: new Date('2026-11-05T09:00:00Z'),
      attemptStatus: 'Submitted',
      assessmentStatus: 'Not Assessed',
      accuracyScore: null,
      wordLevelAccuracy: null,
      phonemeLevelAccuracy: null,
      feedback: 'Awesome job! You said "Banana" clearly.',
      encouragementTip: 'Close lips gently for /b/.',
      aiProvider: null,
      audioUrl: null,
      durationSeconds: null,
      starsEarned: 3,
      isSynced: true,
    },
    // Unsynced local attempt -> MUST NOT appear in server-side teacher counts or tables!
    {
      id: 'att-unsynced',
      studentId: stu1.id,
      activityId: 'act-2',
      activityName: 'Ocean Animals',
      targetWord: 'Fish',
      targetPhonemes: [],
      attemptedAt: new Date('2026-12-25T09:00:00Z'),
      attemptStatus: 'Pending Sync',
      assessmentStatus: 'Assessed',
      accuracyScore: 20,
      wordLevelAccuracy: null,
      phonemeLevelAccuracy: null,
      feedback: null,
      encouragementTip: null,
      aiProvider: null,
      audioUrl: null,
      durationSeconds: 99,
      starsEarned: 3,
      isSynced: false,
    },
  ];

  datasetsMap.set(stu1.id, {
    student: stu1,
    classroom: CLASS_A,
    teacher: TEACHER_A,
    assignedActivities: activities,
    progressRecords,
    attempts,
    rewards: {
      totalStars: stu1.stars,
      badges: stu1.badges,
    },
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function apiGet<T = any>(path: string, authHeader?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: authHeader ? { 'x-test-auth': authHeader } : {},
  });
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

describe('Student Progress Dashboard REST API & Business Rules', () => {
  test('enforces authentication and teacher student-assignment boundaries', async () => {
    const unauth = await apiGet(`/api/students/${STUDENT_1_UUID}/progress`);
    assert.equal(unauth.status, 401);

    const studentRole = await apiGet(
      `/api/students/${STUDENT_1_UUID}/progress`,
      `${STUDENT_1_UUID}:Student`,
    );
    assert.equal(studentRole.status, 403);

    // Teacher A can access Student 1 (Class A), but NOT Student 2 (Class B)
    const allowed = await apiGet(
      `/api/students/${STUDENT_1_UUID}/progress`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.student.studentId, 'STU-001');

    const forbidden = await apiGet(
      `/api/students/${STUDENT_2_UUID}/progress`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(forbidden.status, 403);

    // Administrator can access Student 2
    const adminAllowed = await apiGet(
      `/api/students/STU-002/progress`,
      `${ADMIN_ID}:Administrator`,
    );
    assert.equal(adminAllowed.status, 200);
    assert.equal(adminAllowed.body.student.id, STUDENT_2_UUID);

    // Authorised list only shows Teacher A's students
    const listA = await apiGet('/api/progress/students', `${TEACHER_A_ID}:Teacher`);
    assert.equal(listA.status, 200);
    assert.equal(listA.body.students.length, 2); // STU-001 & STU-003 in Class A
    assert.ok(listA.body.students.every((s: { classId: string }) => s.classId === CLASS_A.id));
  });

  test('computes activity completion strictly from completion records and accuracy strictly from valid AI assessments', async () => {
    const { status, body } = await apiGet(
      `/api/students/STU-001/progress?range=all`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(status, 200);

    // 3 assigned activities: act-1 Completed (explicit record), act-2 In Progress (has attempts, no completion record), act-3 Not Started
    assert.equal(body.summary.assignedActivities, 3);
    assert.equal(body.summary.completedActivities, 1);
    assert.equal(body.summary.activitiesInProgress, 1);
    assert.equal(body.summary.activitiesNotStarted, 1);
    assert.equal(body.summary.completionRatePct, 33.3);

    // 6 synced attempts total (unsynced attempt #7 excluded!)
    assert.equal(body.summary.totalPracticeAttempts, 6);

    // Only att-valid-1 (80%) and att-valid-2 (90%) count -> average = 85% (Inconclusive 0%, Failed, Pending, Legacy excluded!)
    assert.equal(body.summary.validAssessmentCount, 2);
    assert.equal(body.summary.averagePronunciationAccuracy, 85);

    // Practice duration sums only synced positive durations: 14 + 16 + 10 + 8 = 48s (unsynced 99s excluded)
    assert.equal(body.summary.practiceTime.available, true);
    assert.equal(body.summary.practiceTime.totalSeconds, 48);

    // Activity items expose targetWords, highestAccuracy, latestAccuracy, and rewardsDetail
    const appleAct = body.activityCompletion.activities.find(
      (a: { activityId: string }) => a.activityId === 'act-1',
    );
    assert.deepEqual(appleAct.targetWords, ['Apple', 'Banana']);
    assert.equal(appleAct.highestAccuracy, 90);
    assert.equal(appleAct.latestAccuracy, 90);
    assert.equal(appleAct.latestAssessmentStatus, 'Assessed');
    assert.equal(body.rewardsDetail.totalStars, 12);
    assert.equal(body.rewardsDetail.earnedBadges.length, 2);
    assert.ok(body.rewardsDetail.transactions.every((tx: { starsEarned: number }) => tx.starsEarned > 0));
  });

  test('applies date-range filters consistently across progress, attempts, and analytics', async () => {
    // Last 7 days excludes att-old-legacy (Banana from Nov 5)
    const prog7d = await apiGet(
      `/api/students/STU-001/progress?range=7d`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(prog7d.status, 200);
    assert.equal(prog7d.body.summary.totalPracticeAttempts, 5);

    // Custom date range validation rejects startDate > endDate
    const badRange = await apiGet(
      `/api/students/STU-001/progress?range=custom&startDate=2026-12-25&endDate=2026-12-01`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(badRange.status, 400);
  });

  test('filters, sorts, paginates attempts and never reports 0% for inconclusive or failed attempts', async () => {
    const fishAttempts = await apiGet(
      `/api/students/STU-001/attempts?search=fish&sort=oldest`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(fishAttempts.status, 200);
    assert.equal(fishAttempts.body.totalItems, 3); // Inconclusive, Failed, Pending Assessment (unsynced excluded)
    for (const item of fishAttempts.body.items) {
      assert.equal(item.accuracyScore, null);
    }

    // Status filter + pagination
    const assessedOnly = await apiGet(
      `/api/students/STU-001/attempts?status=Assessed&page=1&pageSize=1`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(assessedOnly.status, 200);
    assert.equal(assessedOnly.body.totalItems, 2);
    assert.equal(assessedOnly.body.totalPages, 2);
    assert.equal(assessedOnly.body.items.length, 1);
    assert.equal(assessedOnly.body.items[0].accuracyScore, 90); // newest first
  });

  test('returns accuracy trend, target-word performance, and neutral improvement indicators', async () => {
    const analytics = await apiGet(
      `/api/students/STU-001/analytics?range=all`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(analytics.status, 200);

    // Trend contains ONLY the 2 valid AI assessed points in chronological order (80 -> 90)
    assert.equal(analytics.body.accuracyTrend.length, 2);
    assert.deepEqual(
      analytics.body.accuracyTrend.map((p: { accuracyScore: number }) => p.accuracyScore),
      [80, 90],
    );

    // Target words: Apple (Improving, avg 85%, latest 90%), Fish (Needs More Practice due to 2 unsuccessful/inconclusive, accuracy null), Banana (Not Yet Assessed, accuracy null)
    const words = analytics.body.targetWordPerformance as Array<{
      targetWord: string;
      averageAccuracy: number | null;
      latestAccuracy: number | null;
      indicator: string;
    }>;
    const apple = words.find((w) => w.targetWord === 'Apple')!;
    const fish = words.find((w) => w.targetWord === 'Fish')!;
    const banana = words.find((w) => w.targetWord === 'Banana')!;

    assert.equal(apple.averageAccuracy, 85);
    assert.equal(apple.latestAccuracy, 90);
    assert.equal(apple.indicator, 'Improving');

    assert.equal(fish.averageAccuracy, null);
    assert.equal(fish.indicator, 'Needs More Practice');

    assert.equal(banana.averageAccuracy, null);
    assert.equal(banana.indicator, 'Not Yet Assessed');

    // Phoneme performance aggregated strictly from valid Assessed attempts (/æ/: 85%, /p/: 75%)
    const phonemes = analytics.body.phonemePerformance as Array<{
      phoneme: string;
      totalAssessments: number;
      averageAccuracy: number | null;
    }>;
    const phAe = phonemes.find((p) => p.phoneme === '/æ/')!;
    const phP = phonemes.find((p) => p.phoneme === '/p/')!;
    assert.equal(phAe.totalAssessments, 1);
    assert.equal(phAe.averageAccuracy, 85);
    assert.equal(phP.totalAssessments, 1);
    assert.equal(phP.averageAccuracy, 75);
  });

  test('handles students with zero assigned activities and zero attempts without division by zero', async () => {
    const emptyProg = await apiGet(
      `/api/students/${STUDENT_EMPTY_UUID}/progress`,
      `${TEACHER_A_ID}:Teacher`,
    );
    assert.equal(emptyProg.status, 200);
    assert.equal(emptyProg.body.summary.assignedActivities, 0);
    assert.equal(emptyProg.body.summary.completionRatePct, null);
    assert.equal(emptyProg.body.summary.averagePronunciationAccuracy, null);
    assert.equal(emptyProg.body.summary.practiceTime.available, false);
    assert.equal(emptyProg.body.summary.practiceTime.totalSeconds, null);
  });

  test('aggregates overall and class-level progress strictly for authorised students', async () => {
    // Teacher A sees only Class A (2 students: STU-001 & STU-003), NOT Class B (STU-002)
    const overviewA = await apiGet('/api/progress/overview?range=all', `${TEACHER_A_ID}:Teacher`);
    assert.equal(overviewA.status, 200);
    assert.equal(overviewA.body.overall.totalStudents, 2);
    assert.equal(overviewA.body.overall.totalClasses, 1);
    assert.equal(overviewA.body.classes[0].classId, CLASS_A.id);
    assert.equal(overviewA.body.overall.averageAccuracy, 85);
    assert.equal(overviewA.body.overall.totalAttempts, 6);

    // Admin sees both Class A and Class B (3 students)
    const overviewAdmin = await apiGet(
      '/api/progress/overview?range=all',
      `${ADMIN_ID}:Administrator`,
    );
    assert.equal(overviewAdmin.status, 200);
    assert.equal(overviewAdmin.body.overall.totalStudents, 3);
    assert.equal(overviewAdmin.body.overall.totalClasses, 2);
  });
});
