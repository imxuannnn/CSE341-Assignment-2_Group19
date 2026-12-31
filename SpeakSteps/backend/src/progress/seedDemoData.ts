/**
 * Development-Only Idempotent Demo Data Seeder for SpeakSteps Student Progress Dashboard.
 *
 * Safety requirements enforced:
 *  1. Refuses to run when NODE_ENV === 'production'.
 *  2. Requires explicit flag: ALLOW_DEMO_SEED=true (env) OR --confirm-dev-seed (CLI).
 *  3. Never deletes or overwrites non-demo student, classroom, or user records.
 *  4. Uses deterministic demo IDs and upserts so repeated runs are 100% idempotent.
 *  5. Uses clearly labelled synthetic fixtures (provider: "DEMO_SYNTHETIC_FIXTURE").
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { getPrisma } from '../lib/prisma.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

export const DEMO_TEACHER_UUID = '33333333-3333-4333-8333-000000000390';
export const DEMO_TEACHER_EMAIL = 'demo.teacher@ppdk.usm.my';
export const DEMO_TEACHER_PASSWORD = 'DemoTeacher2026!';

export const DEMO_AMINA_UUID = '33333333-3333-4333-8333-000000000301';
export const DEMO_DANIEL_UUID = '33333333-3333-4333-8333-000000000302';
export const DEMO_MEI_UUID = '33333333-3333-4333-8333-000000000303';

export const DEMO_CLASS_A_ID = 'cls-demo-amina';
export const DEMO_CLASS_B_ID = 'cls-demo-daniel';
export const DEMO_CLASS_C_ID = 'cls-demo-mei';

const SAMPLE_AUDIO_URL = '/api/demo-media/pronunciation-sample.wav';
const FIXTURE_PROVIDER = 'DEMO_SYNTHETIC_FIXTURE';

function hashSecret(secret: string): string {
  const salt = 'demofixturesalt2026ppdkusm000001';
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function daysAgo(days: number, hourUtc = 9, minuteUtc = 15, baseDate = new Date()): Date {
  const d = new Date(baseDate);
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return d;
}

interface DemoEnvelopeSpec {
  attemptStatus: 'Recorded' | 'Submitted' | 'Failed';
  assessmentStatus:
    | 'Assessed'
    | 'Pending Assessment'
    | 'Inconclusive'
    | 'Failed'
    | 'Not Assessed';
  accuracy?: number | null;
  durationSec?: number | null;
  hasAudio?: boolean;
  words?: Array<{ word: string; accuracy: number | null; status?: string }>;
  phonemes?: Array<{ phoneme: string; accuracy: number | null }>;
}

function encodeDemoAssessment(spec: DemoEnvelopeSpec): string {
  const payload = {
    v: 1,
    provider:
      spec.assessmentStatus === 'Not Assessed' || spec.assessmentStatus === 'Pending Assessment'
        ? null
        : FIXTURE_PROVIDER,
    attemptStatus: spec.attemptStatus,
    assessmentStatus: spec.assessmentStatus,
    accuracy: spec.assessmentStatus === 'Assessed' ? (spec.accuracy ?? null) : null,
    durationSec: spec.durationSec ?? null,
    audioUrl: spec.hasAudio ? SAMPLE_AUDIO_URL : null,
    words: spec.words ?? null,
    phonemes: spec.phonemes ?? null,
  };
  return `DEMO_ASSESSMENT:${JSON.stringify(payload)}`;
}

function encodeDemoCompletionAction(params: {
  studentId: string;
  studentName: string;
  activityId: string;
  activityWord: string;
}): string {
  const marker = JSON.stringify({
    studentId: params.studentId,
    activityId: params.activityId,
    status: 'Completed',
    progressPct: 100,
    completedTargetsCount: 1,
  });
  return `[DEMO] ${params.studentName} completed pronunciation activity "${params.activityWord}" [DEMO_PROGRESS:${marker}]`;
}

function assertDevelopmentSafety(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'ABORTED: Demo data seeding is strictly forbidden when NODE_ENV === "production".',
    );
  }

  const flagConfirmed =
    process.env.ALLOW_DEMO_SEED === 'true' ||
    process.argv.includes('--confirm-dev-seed');

  if (!flagConfirmed) {
    throw new Error(
      'ABORTED: Explicit development confirmation required. Re-run with ALLOW_DEMO_SEED=true or pass --confirm-dev-seed.',
    );
  }

  const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
  if (!dbUrl) {
    throw new Error('ABORTED: DATABASE_URL is not configured in backend/.env.');
  }
  if (dbUrl.includes('production') || dbUrl.includes('-prod.')) {
    throw new Error(
      'ABORTED: DATABASE_URL appears to reference a production instance. Demo seeding refused.',
    );
  }
}

export async function runDemoSeed(): Promise<void> {
  assertDevelopmentSafety();
  const prisma = getPrisma();
  const now = new Date();

  console.log('Starting idempotent SpeakSteps development demo seed...');

  // 1. Upsert dedicated Demo Teacher account (never overwrites non-demo accounts)
  const existingEmailOwner = await prisma.staffUser.findUnique({
    where: { email: DEMO_TEACHER_EMAIL },
  });
  if (existingEmailOwner && existingEmailOwner.id !== DEMO_TEACHER_UUID) {
    throw new Error(
      `ABORTED: ${DEMO_TEACHER_EMAIL} is owned by a non-demo user (${existingEmailOwner.id}).`,
    );
  }

  await prisma.staffUser.upsert({
    where: { id: DEMO_TEACHER_UUID },
    update: {
      name: 'Demo Teacher (PPDK)',
      email: DEMO_TEACHER_EMAIL,
      role: 'Teacher',
      status: 'Active',
      assignedClassIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      passwordHash: hashSecret(DEMO_TEACHER_PASSWORD),
    },
    create: {
      id: DEMO_TEACHER_UUID,
      name: 'Demo Teacher (PPDK)',
      email: DEMO_TEACHER_EMAIL,
      role: 'Teacher',
      status: 'Active',
      assignedClassIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      registeredAt: '2026-11-01',
      passwordHash: hashSecret(DEMO_TEACHER_PASSWORD),
    },
  });

  // Check if an active teacher with an existing classroom exists (e.g. developer's active teacher login)
  // so setting classroom.teacherId makes the 3 demo classes visible to BOTH that teacher and Demo Teacher
  // without modifying any existing user row!
  const existingActiveClass = await prisma.classroom.findFirst({
    where: {
      NOT: { id: { startsWith: 'cls-demo-' } },
      teacherId: { not: '' },
    },
    orderBy: { createdAt: 'asc' },
  });
  const primaryClassTeacherId = existingActiveClass?.teacherId || DEMO_TEACHER_UUID;

  // 2. Upsert 3 Demo Classrooms (isolated from existing classes so real students are unaffected)
  const demoClasses = [
    {
      id: DEMO_CLASS_A_ID,
      classCode: 'DEMO-CLS-A',
      name: 'Demo Class A (Active Progress)',
      teacherId: primaryClassTeacherId,
    },
    {
      id: DEMO_CLASS_B_ID,
      classCode: 'DEMO-CLS-B',
      name: 'Demo Class B (Guided Practice)',
      teacherId: primaryClassTeacherId,
    },
    {
      id: DEMO_CLASS_C_ID,
      classCode: 'DEMO-CLS-C',
      name: 'Demo Class C (Starter Orientation)',
      teacherId: primaryClassTeacherId,
    },
  ];

  for (const cls of demoClasses) {
    await prisma.classroom.upsert({
      where: { id: cls.id },
      update: {
        classCode: cls.classCode,
        name: cls.name,
        teacherId: cls.teacherId,
      },
      create: cls,
    });
  }

  // 3. Upsert Three Demo Students (Section 2 & Section 7)
  const demoPinHash = hashSecret('1234');
  const demoStudents = [
    {
      id: DEMO_AMINA_UUID,
      studentId: 'STU-101',
      name: 'Demo Amina',
      status: 'Active',
      authReference: 'STU-101',
      classId: DEMO_CLASS_A_ID,
      avatar: 'amina',
      pinSet: true,
      pinHash: demoPinHash,
      guardianContact: '+60 00-000 0001 (DEMO)',
      teacherNotes:
        '[Level: Beginner – Word Clarity] Consistent participation; articulating bilabials and two-syllable nouns clearly. [DEMO_FIXTURE]',
      stars: 20,
      badges: ['First Word', 'Brave Speaker', 'Star Listener'],
      dailyGoalWords: 5,
      wordsCompletedToday: 4,
      lastAccessedAt: daysAgo(1, 10, 30, now),
      prefTextSize: 'Large (Recommended)',
      prefAudioSpeed: 'Slow & Clear (0.85x)',
      prefSoundEnabled: true,
      prefHighContrast: false,
      prefReducedMotion: true,
    },
    {
      id: DEMO_DANIEL_UUID,
      studentId: 'STU-102',
      name: 'Demo Daniel',
      status: 'Active',
      authReference: 'STU-102',
      classId: DEMO_CLASS_B_ID,
      avatar: 'daniel',
      pinSet: true,
      pinHash: demoPinHash,
      guardianContact: '+60 00-000 0002 (DEMO)',
      teacherNotes:
        '[Level: Beginner – Sound Blending] Benefits from slower audio prompts on /sk/ clusters ("School") and /w/ glides ("Water"). [DEMO_FIXTURE]',
      stars: 8,
      badges: ['First Word'],
      dailyGoalWords: 4,
      wordsCompletedToday: 1,
      lastAccessedAt: daysAgo(1, 11, 15, now),
      prefTextSize: 'Extra Large',
      prefAudioSpeed: 'Gentle Pitch + Slow',
      prefSoundEnabled: true,
      prefHighContrast: true,
      prefReducedMotion: true,
    },
    {
      id: DEMO_MEI_UUID,
      studentId: 'STU-103',
      name: 'Demo Mei',
      status: 'Active',
      authReference: 'STU-103',
      classId: DEMO_CLASS_C_ID,
      avatar: 'mei',
      pinSet: true,
      pinHash: demoPinHash,
      guardianContact: '+60 00-000 0003 (DEMO)',
      teacherNotes:
        '[Level: Starter – First Words] Newly enrolled learner exploring first word prompts at a calm pace. [DEMO_FIXTURE]',
      stars: 0,
      badges: [] as string[],
      dailyGoalWords: 3,
      wordsCompletedToday: 0,
      lastAccessedAt: daysAgo(1, 9, 45, now),
      prefTextSize: 'Large (Recommended)',
      prefAudioSpeed: 'Slow & Clear (0.85x)',
      prefSoundEnabled: true,
      prefHighContrast: false,
      prefReducedMotion: true,
    },
  ];

  for (const stu of demoStudents) {
    const conflict = await prisma.student.findUnique({ where: { studentId: stu.studentId } });
    if (conflict && conflict.id !== stu.id) {
      throw new Error(
        `ABORTED: Student ID ${stu.studentId} already belongs to non-demo student ${conflict.id}.`,
      );
    }
    await prisma.student.upsert({
      where: { id: stu.id },
      update: stu,
      create: stu,
    });
  }

  // 4. Upsert 10 Demo Learning Activities & Target Words (Section 3)
  // Assigned via classIds so:
  //   - Demo Amina (DEMO_CLASS_A_ID) gets 8 activities
  //   - Demo Daniel (DEMO_CLASS_B_ID) gets 10 activities
  //   - Demo Mei (DEMO_CLASS_C_ID) gets 5 activities
  //   - Non-demo classrooms remain untouched!
  const demoActivities = [
    {
      id: 'demo-act-apple',
      word: 'Apple',
      category: 'Everyday Foods',
      phonetic: '/æ/ /p/ /əl/',
      articulationTip: 'Open your mouth wide for /æ/, press both lips gently for /p/, then lift your tongue tip for /l/.',
      exampleSentence: 'I eat a red apple.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(50, 8, 0, now),
    },
    {
      id: 'demo-act-banana',
      word: 'Banana',
      category: 'Everyday Foods',
      phonetic: '/b/ /ə/ /n/ /ɑː/',
      articulationTip: 'Bring both lips together for /b/, then tap your tongue behind your top teeth for /n/.',
      exampleSentence: 'The banana is sweet and soft.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(49, 8, 0, now),
    },
    {
      id: 'demo-act-fish',
      word: 'Fish',
      category: 'Animals',
      phonetic: '/f/ /ɪ/ /ʃ/',
      articulationTip: 'Rest your top teeth lightly on your lower lip for /f/, and round your lips gently for /ʃ/.',
      exampleSentence: 'The little fish swims fast.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(48, 8, 0, now),
    },
    {
      id: 'demo-act-school',
      word: 'School',
      category: 'Places & Routines',
      phonetic: '/s/ /k/ /uː/ /l/',
      articulationTip: 'Start with a gentle snake sound /s/, tap the back of your tongue for /k/, and round lips for /uː/.',
      exampleSentence: 'We smile with friends at school.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(47, 8, 0, now),
    },
    {
      id: 'demo-act-cat',
      word: 'Cat',
      category: 'Animals',
      phonetic: '/k/ /æ/ /t/',
      articulationTip: 'Lift the back of your tongue for /k/, open wide for /æ/, and tap cleanly on /t/.',
      exampleSentence: 'The cat sleeps on a mat.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID, DEMO_CLASS_C_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(46, 8, 0, now),
    },
    {
      id: 'demo-act-water',
      word: 'Water',
      category: 'Daily Needs',
      phonetic: '/w/ /ɔː/ /t/ /ər/',
      articulationTip: 'Round your lips into a small circle for /w/, then tap your tongue behind your front teeth for /t/.',
      exampleSentence: 'Please may I drink some water?',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(45, 8, 0, now),
    },
    {
      id: 'demo-act-rabbit',
      word: 'Rabbit',
      category: 'Animals',
      phonetic: '/r/ /æ/ /b/ /ɪ/ /t/',
      articulationTip: 'Curl your tongue slightly without touching the roof for /r/, then close lips gently for /b/.',
      exampleSentence: 'The white rabbit hops in the garden.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(44, 8, 0, now),
    },
    {
      id: 'demo-act-spoon',
      word: 'Spoon',
      category: 'Everyday Objects',
      phonetic: '/s/ /p/ /uː/ /n/',
      articulationTip: 'Make a soft /s/ hiss, close lips for /p/, and hum gently through your nose on /n/.',
      exampleSentence: 'Hold the spoon for soup.',
      classIds: [DEMO_CLASS_A_ID, DEMO_CLASS_B_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(43, 8, 0, now),
    },
    {
      id: 'demo-act-yellow',
      word: 'Yellow',
      category: 'Colours',
      phonetic: '/j/ /ɛ/ /l/ /oʊ/',
      articulationTip: 'Start with a gentle /j/ glide ("y"), lift your tongue tip for /l/, and round into /oʊ/.',
      exampleSentence: 'The warm sun is bright yellow.',
      classIds: [DEMO_CLASS_B_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(42, 8, 0, now),
    },
    {
      id: 'demo-act-turtle',
      word: 'Turtle',
      category: 'Animals',
      phonetic: '/t/ /ɜːr/ /t/ /əl/',
      articulationTip: 'Tap your tongue tip cleanly behind your top teeth for both /t/ sounds.',
      exampleSentence: 'The green turtle walks slowly.',
      classIds: [DEMO_CLASS_B_ID],
      createdBy: 'Demo Teacher (PPDK)',
      createdAt: daysAgo(41, 8, 0, now),
    },
  ];

  // Upsert the 10 demo words into LessonActivity + PronunciationTarget (single source of truth)
  // so Pronunciation Content (teacher), My Activities (student), and Student Progress stay consistent.
  const demoActivityUuidByKey = new Map<string, string>();
  for (let i = 0; i < demoActivities.length; i += 1) {
    const act = demoActivities[i];
    const suffix = String(i + 1).padStart(2, '0');
    const lessonActivityId = `33333333-3333-4333-8333-0000000004${suffix}`;
    const targetId = `33333333-3333-4333-8333-0000000005${suffix}`;
    demoActivityUuidByKey.set(act.id, lessonActivityId);
    const phonemes = act.phonetic.split(' ').filter(Boolean);

    await prisma.lessonActivity.upsert({
      where: { id: lessonActivityId },
      update: {
        title: act.word,
        description: `${act.category} · ${act.exampleSentence}`,
        activityType: 'WORD',
        difficultyLevel: 'BEGINNER',
        isPublished: true,
        publishedAt: act.createdAt,
        approvedBy: DEMO_TEACHER_UUID,
        approvedAt: act.createdAt,
        classIds: act.classIds,
        createdBy: DEMO_TEACHER_UUID,
      },
      create: {
        id: lessonActivityId,
        title: act.word,
        description: `${act.category} · ${act.exampleSentence}`,
        activityType: 'WORD',
        difficultyLevel: 'BEGINNER',
        isPublished: true,
        publishedAt: act.createdAt,
        approvedBy: DEMO_TEACHER_UUID,
        approvedAt: act.createdAt,
        classIds: act.classIds,
        createdBy: DEMO_TEACHER_UUID,
        createdAt: act.createdAt,
      },
    });

    await prisma.pronunciationTarget.upsert({
      where: { id: targetId },
      update: {
        lessonActivityId,
        targetText: act.word,
        phonemes,
        articulationGuidance: act.articulationTip,
        orderIndex: 0,
      },
      create: {
        id: targetId,
        lessonActivityId,
        targetText: act.word,
        phonemes,
        articulationGuidance: act.articulationTip,
        orderIndex: 0,
      },
    });
  }

  // Also upsert 3 Demo Lesson Plans & Assignments so Demo Teacher's Lesson Plans
  // and Demo Students' Lesson Plan tabs match the assigned words in Student Progress & My Activities.
  const getVisibleLessonActivityIds = async (classId: string, fallbackCount: number) => {
    const rows = await prisma.lessonActivity.findMany({
      where: {
        isPublished: true,
        createdBy: DEMO_TEACHER_UUID,
        OR: [{ classIds: { isEmpty: true } }, { classIds: { has: classId } }],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (rows.length > 0) return rows.map((a) => a.id);
    return Array.from(
      { length: fallbackCount },
      (_, idx) => `33333333-3333-4333-8333-0000000004${String(idx + 1).padStart(2, '0')}`,
    );
  };

  const [aminaActivityIds, danielActivityIds, meiActivityIds] = await Promise.all([
    getVisibleLessonActivityIds(DEMO_CLASS_A_ID, 8),
    getVisibleLessonActivityIds(DEMO_CLASS_B_ID, 10),
    getVisibleLessonActivityIds(DEMO_CLASS_C_ID, 5),
  ]);

  const demoPlanDefs = [
    {
      planId: '33333333-3333-4333-8333-000000000601',
      assignmentId: '33333333-3333-4333-8333-000000000701',
      studentId: DEMO_AMINA_UUID,
      title: 'Demo Amina — Weekly Pronunciation Plan',
      description: 'All assigned pronunciation words and sounds for Demo Amina.',
      goals: 'Practise clear /k/, /f/, and /s/ sounds at a calm, comfortable pace.',
      activityIds: aminaActivityIds,
    },
    {
      planId: '33333333-3333-4333-8333-000000000602',
      assignmentId: '33333333-3333-4333-8333-000000000702',
      studentId: DEMO_DANIEL_UUID,
      title: 'Demo Daniel — Guided Practice Plan',
      description: 'All assigned pronunciation words and sounds for Demo Daniel.',
      goals: 'Build steady pacing on /sp/, /sk/, and initial consonant sounds.',
      activityIds: danielActivityIds,
    },
    {
      planId: '33333333-3333-4333-8333-000000000603',
      assignmentId: '33333333-3333-4333-8333-000000000703',
      studentId: DEMO_MEI_UUID,
      title: 'Demo Mei — Starter Orientation Plan',
      description: 'All assigned starter pronunciation words and sounds for Demo Mei.',
      goals: 'Complete first starter pronunciation words comfortably.',
      activityIds: meiActivityIds,
    },
  ];

  const demoDueDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);

  for (const def of demoPlanDefs) {
    await prisma.lessonPlan.upsert({
      where: { id: def.planId },
      update: {
        title: def.title,
        description: def.description,
        goals: def.goals,
        activityIds: def.activityIds,
        createdBy: DEMO_TEACHER_UUID,
      },
      create: {
        id: def.planId,
        title: def.title,
        description: def.description,
        goals: def.goals,
        activityIds: def.activityIds,
        createdBy: DEMO_TEACHER_UUID,
      },
    });

    await prisma.lessonAssignment.upsert({
      where: { id: def.assignmentId },
      update: {
        planId: def.planId,
        studentId: def.studentId,
        classId: null,
        assignedBy: DEMO_TEACHER_UUID,
        dueDate: demoDueDate,
        status: 'ASSIGNED',
      },
      create: {
        id: def.assignmentId,
        planId: def.planId,
        studentId: def.studentId,
        classId: null,
        assignedBy: DEMO_TEACHER_UUID,
        dueDate: demoDueDate,
        status: 'ASSIGNED',
      },
    });
  }

  // 5. Upsert Demo Activity Completion Records (Section 6)
  // Clean up only prior demo-prog-* entries before upserting so counts stay exact across re-runs.
  await prisma.activityLog.deleteMany({
    where: { id: { startsWith: 'demo-prog-' } },
  });

  const completionEntries = [
    // Demo Amina: 5 Completed (Apple, Banana, Fish, School, Cat) out of 8 assigned -> 62.5%
    { id: 'demo-prog-amina-apple', studentId: DEMO_AMINA_UUID, studentName: 'Demo Amina', activityId: 'demo-act-apple', word: 'Apple', daysBack: 6 },
    { id: 'demo-prog-amina-banana', studentId: DEMO_AMINA_UUID, studentName: 'Demo Amina', activityId: 'demo-act-banana', word: 'Banana', daysBack: 9 },
    { id: 'demo-prog-amina-fish', studentId: DEMO_AMINA_UUID, studentName: 'Demo Amina', activityId: 'demo-act-fish', word: 'Fish', daysBack: 5 },
    { id: 'demo-prog-amina-school', studentId: DEMO_AMINA_UUID, studentName: 'Demo Amina', activityId: 'demo-act-school', word: 'School', daysBack: 4 },
    { id: 'demo-prog-amina-cat', studentId: DEMO_AMINA_UUID, studentName: 'Demo Amina', activityId: 'demo-act-cat', word: 'Cat', daysBack: 3 },
    // Demo Daniel: 3 Completed (Apple, Cat, Fish — Wait: let's add Fish attempt or keep Apple, Cat, Banana? Let's verify!)
    { id: 'demo-prog-daniel-apple', studentId: DEMO_DANIEL_UUID, studentName: 'Demo Daniel', activityId: 'demo-act-apple', word: 'Apple', daysBack: 22 },
    { id: 'demo-prog-daniel-cat', studentId: DEMO_DANIEL_UUID, studentName: 'Demo Daniel', activityId: 'demo-act-cat', word: 'Cat', daysBack: 2 },
    { id: 'demo-prog-daniel-fish', studentId: DEMO_DANIEL_UUID, studentName: 'Demo Daniel', activityId: 'demo-act-fish', word: 'Fish', daysBack: 17 },
    // Demo Mei: 0 Completed!
  ];

  for (const entry of completionEntries) {
    const resolvedActivityId = demoActivityUuidByKey.get(entry.activityId) ?? entry.activityId;
    const ts = daysAgo(entry.daysBack, 14, 0, now);
    await prisma.studentActivityProgress.upsert({
      where: {
        studentId_activityId: {
          studentId: entry.studentId,
          activityId: resolvedActivityId,
        },
      },
      update: {
        progressStatus: 'COMPLETED',
        completedAt: ts,
        startedAt: ts,
      },
      create: {
        studentId: entry.studentId,
        activityId: resolvedActivityId,
        progressStatus: 'COMPLETED',
        attemptCount: 1,
        timeSpentSeconds: 10,
        startedAt: ts,
        completedAt: ts,
      },
    });
    await prisma.activityLog.create({
      data: {
        id: entry.id,
        account: `${entry.studentName} (DEMO)`,
        action: encodeDemoCompletionAction({
          studentId: entry.studentId,
          studentName: entry.studentName,
          activityId: resolvedActivityId,
          activityWord: entry.word,
        }),
        timestamp: ts.toISOString().slice(0, 10),
        createdAt: ts,
      },
    });
  }

  // 6. Upsert Synthetic Practice Attempts & Assessment Fixtures (Sections 4 & 5)
  // Delete only prior demo-att-* rows belonging to the 3 demo student UUIDs for clean idempotency
  await prisma.practiceAttempt.deleteMany({
    where: {
      id: { startsWith: 'demo-att-' },
      studentId: { in: [DEMO_AMINA_UUID, DEMO_DANIEL_UUID, DEMO_MEI_UUID] },
    },
  });

  const demoAttempts = [
    // ==================== STUDENT A: DEMO AMINA ====================
    // 12 Valid Assessed attempts (scores sum to 1008 -> 84.0% All-Time average)
    // + 1 Pending Assessment (Rabbit) + 1 Not Assessed warmup (Water) = 14 total attempts.
    // Completed activities (5): Apple, Banana, Fish, School, Cat.
    // In-Progress activities (2): Water, Rabbit (practised, NO completion record).
    // Not Started activity (1): Spoon (0 attempts).
    {
      id: 'demo-att-amina-01',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] Good opening /æ/ vowel; /p/ release was slightly soft on first attempt.',
      encouragementTip: 'Press both lips together gently before releasing /p/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 76,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Apple', accuracy: 76 }],
        phonemes: [
          { phoneme: '/æ/', accuracy: 82 },
          { phoneme: '/p/', accuracy: 70 },
          { phoneme: '/əl/', accuracy: 76 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(45, 9, 10, now),
    },
    {
      id: 'demo-att-amina-02',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] Stronger bilabial /p/ closure and steady ending /l/.',
      encouragementTip: 'Keep lifting your tongue tip cleanly at the end of "apple".',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 84,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Apple', accuracy: 84 }],
        phonemes: [
          { phoneme: '/æ/', accuracy: 86 },
          { phoneme: '/p/', accuracy: 82 },
          { phoneme: '/əl/', accuracy: 84 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(24, 9, 30, now),
    },
    {
      id: 'demo-att-amina-03',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-banana',
      word: 'Banana',
      spokenText: 'banana',
      feedbackMessage: '[DEMO] Clear rhythm across all three syllables of "Banana".',
      encouragementTip: 'Tap your tongue gently behind your top teeth for /n/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 80,
        durationSec: 6,
        hasAudio: false,
        words: [{ word: 'Banana', accuracy: 80 }],
        phonemes: [
          { phoneme: '/b/', accuracy: 84 },
          { phoneme: '/ə/', accuracy: 78 },
          { phoneme: '/n/', accuracy: 80 },
          { phoneme: '/ɑː/', accuracy: 78 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(21, 10, 0, now),
    },
    {
      id: 'demo-att-amina-04',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-fish',
      word: 'Fish',
      spokenText: 'fish',
      feedbackMessage: '[DEMO] Crisp /f/ onset and smooth /ʃ/ ending.',
      encouragementTip: 'Round your lips slightly for the quiet "sh" sound.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 85,
        durationSec: 4,
        hasAudio: true,
        words: [{ word: 'Fish', accuracy: 85 }],
        phonemes: [
          { phoneme: '/f/', accuracy: 88 },
          { phoneme: '/ɪ/', accuracy: 84 },
          { phoneme: '/ʃ/', accuracy: 83 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(18, 9, 20, now),
    },
    {
      id: 'demo-att-amina-05',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-school',
      word: 'School',
      spokenText: 'school',
      feedbackMessage: '[DEMO] Good effort blending the /s/ and /k/ cluster at the start of "School".',
      encouragementTip: 'Hold a short /s/ sound smoothly into /k/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 78,
        durationSec: 6,
        hasAudio: false,
        words: [{ word: 'School', accuracy: 78 }],
        phonemes: [
          { phoneme: '/s/', accuracy: 76 },
          { phoneme: '/k/', accuracy: 75 },
          { phoneme: '/uː/', accuracy: 82 },
          { phoneme: '/l/', accuracy: 79 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(15, 10, 15, now),
    },
    {
      id: 'demo-att-amina-06',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-cat',
      word: 'Cat',
      spokenText: 'cat',
      feedbackMessage: '[DEMO] Confident /k/ onset and clear final /t/ release.',
      encouragementTip: 'Great job tapping the final /t/ clearly!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 88,
        durationSec: 4,
        hasAudio: true,
        words: [{ word: 'Cat', accuracy: 88 }],
        phonemes: [
          { phoneme: '/k/', accuracy: 90 },
          { phoneme: '/æ/', accuracy: 88 },
          { phoneme: '/t/', accuracy: 86 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(12, 9, 45, now),
    },
    {
      id: 'demo-att-amina-07',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-water',
      word: 'Water',
      spokenText: 'water',
      feedbackMessage: '[DEMO] Guided classroom warmup repetition (unassessed practice entry).',
      encouragementTip: 'Round your lips gently for /w/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Not Assessed',
        accuracy: null,
        durationSec: null,
        hasAudio: false,
      }),
      starsEarned: 1,
      createdAt: daysAgo(10, 11, 0, now),
    },
    {
      id: 'demo-att-amina-08',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-banana',
      word: 'Banana',
      spokenText: 'banana',
      feedbackMessage: '[DEMO] Improved nasal /n/ clarity and smooth vowel transitions.',
      encouragementTip: 'Wonderful steady pace across all syllables!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 86,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Banana', accuracy: 86 }],
        phonemes: [
          { phoneme: '/b/', accuracy: 88 },
          { phoneme: '/ə/', accuracy: 84 },
          { phoneme: '/n/', accuracy: 87 },
          { phoneme: '/ɑː/', accuracy: 85 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(9, 9, 30, now),
    },
    {
      id: 'demo-att-amina-09',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] Excellent pronunciation accuracy across all phonemes in "Apple".',
      encouragementTip: 'Clear and confident pronunciation!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 92,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Apple', accuracy: 92 }],
        phonemes: [
          { phoneme: '/æ/', accuracy: 94 },
          { phoneme: '/p/', accuracy: 91 },
          { phoneme: '/əl/', accuracy: 91 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(6, 9, 15, now),
    },
    {
      id: 'demo-att-amina-10',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-fish',
      word: 'Fish',
      spokenText: 'fish',
      feedbackMessage: '[DEMO] Consistent fricative control on both /f/ and /ʃ/.',
      encouragementTip: 'Keep up your smooth airflow on /ʃ/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 87,
        durationSec: 4,
        hasAudio: false,
        words: [{ word: 'Fish', accuracy: 87 }],
        phonemes: [
          { phoneme: '/f/', accuracy: 89 },
          { phoneme: '/ɪ/', accuracy: 86 },
          { phoneme: '/ʃ/', accuracy: 86 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(5, 10, 5, now),
    },
    {
      id: 'demo-att-amina-11',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-school',
      word: 'School',
      spokenText: 'school',
      feedbackMessage: '[DEMO] Noticeable improvement on the /sk/ consonant blend.',
      encouragementTip: 'Smooth transition from /s/ to /k/!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 82,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'School', accuracy: 82 }],
        phonemes: [
          { phoneme: '/s/', accuracy: 81 },
          { phoneme: '/k/', accuracy: 80 },
          { phoneme: '/uː/', accuracy: 85 },
          { phoneme: '/l/', accuracy: 82 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(4, 9, 40, now),
    },
    {
      id: 'demo-att-amina-12',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-cat',
      word: 'Cat',
      spokenText: 'cat',
      feedbackMessage: '[DEMO] Very clear vowel and final consonant articulation.',
      encouragementTip: 'Awesome clarity on "Cat"!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 90,
        durationSec: 4,
        hasAudio: true,
        words: [{ word: 'Cat', accuracy: 90 }],
        phonemes: [
          { phoneme: '/k/', accuracy: 92 },
          { phoneme: '/æ/', accuracy: 90 },
          { phoneme: '/t/', accuracy: 88 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(3, 10, 20, now),
    },
    {
      id: 'demo-att-amina-13',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-water',
      word: 'Water',
      spokenText: 'water',
      feedbackMessage: '[DEMO] Clear rounded /w/ onset; continue practising medial /t/ clarity.',
      encouragementTip: 'Tap your tongue lightly behind your top teeth for the middle /t/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 80,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Water', accuracy: 80 }],
        phonemes: [
          { phoneme: '/w/', accuracy: 85 },
          { phoneme: '/ɔː/', accuracy: 82 },
          { phoneme: '/t/', accuracy: 75 },
          { phoneme: '/ər/', accuracy: 78 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(2, 9, 50, now),
    },
    {
      id: 'demo-att-amina-14',
      studentId: DEMO_AMINA_UUID,
      activityId: 'demo-act-rabbit',
      word: 'Rabbit',
      spokenText: 'rabbit',
      feedbackMessage: '[DEMO] Recording uploaded and queued for pronunciation evaluation.',
      encouragementTip: 'Curl your tongue gently at the start for /r/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Recorded',
        assessmentStatus: 'Pending Assessment',
        accuracy: null,
        durationSec: 5,
        hasAudio: true,
      }),
      starsEarned: 0,
      createdAt: daysAgo(1, 10, 25, now),
    },

    // ==================== STUDENT B: DEMO DANIEL ====================
    // 7 Valid Assessed attempts (52 + 74 + 68 + 58 + 56 + 63 + 69 -> wait: let's keep exact 7 valid attempts!)
    // Let's check:
    //   1) School (52%)
    //   2) Apple (74%) - Completed
    //   3) Fish (68%)  - Completed
    //   4) School (58%)
    //   5) Water (56%)
    //   6) Banana (63%)
    //   7) Cat (71%)   - Completed
    // Sum of 7 valid scores = 52 + 74 + 68 + 58 + 56 + 63 + 71 = 442 -> 442 / 7 = 63.1%
    // Plus: 2 Inconclusive (School, Water), 2 Failed (Water, Banana), 1 Pending Assessment (Rabbit) = 12 total attempts!
    // Completed (3): Apple, Cat, Fish.
    // In Progress (4): School, Water, Banana, Rabbit.
    // Not Started (3): Spoon, Yellow, Turtle.
    {
      id: 'demo-att-daniel-01',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-school',
      word: 'School',
      spokenText: 'kool',
      feedbackMessage: '[DEMO] Initial /s/ in the /sk/ cluster was omitted; practice slow snake hiss first.',
      encouragementTip: 'Start with a gentle "sss" sound before tapping /k/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 52,
        durationSec: 7,
        hasAudio: true,
        words: [{ word: 'School', accuracy: 52, status: 'Cluster reduction' }],
        phonemes: [
          { phoneme: '/s/', accuracy: 30 },
          { phoneme: '/k/', accuracy: 62 },
          { phoneme: '/uː/', accuracy: 68 },
          { phoneme: '/l/', accuracy: 48 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(38, 9, 15, now),
    },
    {
      id: 'demo-att-daniel-02',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] Steady /æ/ vowel and clear lip closure on /p/.',
      encouragementTip: 'Lift your tongue tip gently at the end for /l/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 74,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Apple', accuracy: 74 }],
        phonemes: [
          { phoneme: '/æ/', accuracy: 80 },
          { phoneme: '/p/', accuracy: 74 },
          { phoneme: '/əl/', accuracy: 68 },
        ],
      }),
      starsEarned: 2,
      createdAt: daysAgo(22, 10, 0, now),
    },
    {
      id: 'demo-att-daniel-03',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-school',
      word: 'School',
      spokenText: '',
      feedbackMessage: '[DEMO] Background classroom noise prevented reliable phoneme scoring.',
      encouragementTip: 'Try recording in a quiet corner with the tablet microphone close.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Inconclusive',
        accuracy: null,
        durationSec: 6,
        hasAudio: true,
      }),
      starsEarned: 0,
      createdAt: daysAgo(19, 10, 20, now),
    },
    {
      id: 'demo-att-daniel-04',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-fish',
      word: 'Fish',
      spokenText: 'fis',
      feedbackMessage: '[DEMO] Clear /f/ onset; final /ʃ/ sounded slightly close to /s/.',
      encouragementTip: 'Round your lips slightly forward on the ending "sh" sound.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 68,
        durationSec: 5,
        hasAudio: true,
        words: [{ word: 'Fish', accuracy: 68 }],
        phonemes: [
          { phoneme: '/f/', accuracy: 78 },
          { phoneme: '/ɪ/', accuracy: 72 },
          { phoneme: '/ʃ/', accuracy: 54 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(17, 9, 30, now),
    },
    {
      id: 'demo-att-daniel-05',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-school',
      word: 'School',
      spokenText: 'skool',
      feedbackMessage: '[DEMO] Beginning /s/ sound emerged; continue practising smooth blending into /k/.',
      encouragementTip: 'Great effort adding the /s/ sound at the start!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 58,
        durationSec: 6,
        hasAudio: true,
        words: [{ word: 'School', accuracy: 58 }],
        phonemes: [
          { phoneme: '/s/', accuracy: 48 },
          { phoneme: '/k/', accuracy: 60 },
          { phoneme: '/uː/', accuracy: 70 },
          { phoneme: '/l/', accuracy: 54 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(15, 11, 10, now),
    },
    {
      id: 'demo-att-daniel-06',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-water',
      word: 'Water',
      spokenText: '',
      feedbackMessage: '[DEMO] Audio upload interrupted before assessment could complete.',
      encouragementTip: 'Hold the record button until you finish saying the word.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Failed',
        assessmentStatus: 'Failed',
        accuracy: null,
        durationSec: null,
        hasAudio: false,
      }),
      starsEarned: 0,
      createdAt: daysAgo(13, 9, 45, now),
    },
    {
      id: 'demo-att-daniel-07',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-water',
      word: 'Water',
      spokenText: 'wa-er',
      feedbackMessage: '[DEMO] Rounded /w/ was audible, but medial /t/ needed clearer tongue contact.',
      encouragementTip: 'Tap your tongue gently behind your top front teeth for /t/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 56,
        durationSec: 6,
        hasAudio: true,
        words: [{ word: 'Water', accuracy: 56 }],
        phonemes: [
          { phoneme: '/w/', accuracy: 70 },
          { phoneme: '/ɔː/', accuracy: 62 },
          { phoneme: '/t/', accuracy: 40 },
          { phoneme: '/ər/', accuracy: 52 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(11, 10, 5, now),
    },
    {
      id: 'demo-att-daniel-08',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-banana',
      word: 'Banana',
      spokenText: '',
      feedbackMessage: '[DEMO] Evaluation service timed out while processing audio frame.',
      encouragementTip: 'Please try recording "Banana" one more time.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Failed',
        accuracy: null,
        durationSec: null,
        hasAudio: false,
      }),
      starsEarned: 0,
      createdAt: daysAgo(8, 10, 40, now),
    },
    {
      id: 'demo-att-daniel-09',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-banana',
      word: 'Banana',
      spokenText: 'ba-na',
      feedbackMessage: '[DEMO] First two syllables were clear; remember to finish the final syllable.',
      encouragementTip: 'Clap three gentle beats: ba - na - na.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 63,
        durationSec: 6,
        hasAudio: true,
        words: [{ word: 'Banana', accuracy: 63 }],
        phonemes: [
          { phoneme: '/b/', accuracy: 76 },
          { phoneme: '/ə/', accuracy: 66 },
          { phoneme: '/n/', accuracy: 58 },
          { phoneme: '/ɑː/', accuracy: 52 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(5, 9, 25, now),
    },
    {
      id: 'demo-att-daniel-10',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-water',
      word: 'Water',
      spokenText: '',
      feedbackMessage: '[DEMO] Voice volume was too quiet to extract reliable phoneme scores.',
      encouragementTip: 'Speak in a comfortable, steady voice towards the tablet.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Inconclusive',
        accuracy: null,
        durationSec: 5,
        hasAudio: true,
      }),
      starsEarned: 0,
      createdAt: daysAgo(3, 10, 10, now),
    },
    {
      id: 'demo-att-daniel-11',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-cat',
      word: 'Cat',
      spokenText: 'cat',
      feedbackMessage: '[DEMO] Good /k/ and /æ/ sounds; tap the final /t/ a bit more firmly.',
      encouragementTip: 'Nice progress on "Cat"!',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        accuracy: 71,
        durationSec: 5,
        hasAudio: false,
        words: [{ word: 'Cat', accuracy: 71 }],
        phonemes: [
          { phoneme: '/k/', accuracy: 75 },
          { phoneme: '/æ/', accuracy: 74 },
          { phoneme: '/t/', accuracy: 64 },
        ],
      }),
      starsEarned: 1,
      createdAt: daysAgo(2, 9, 55, now),
    },
    {
      id: 'demo-att-daniel-12',
      studentId: DEMO_DANIEL_UUID,
      activityId: 'demo-act-rabbit',
      word: 'Rabbit',
      spokenText: 'rabbit',
      feedbackMessage: '[DEMO] Recording received and awaiting pronunciation assessment.',
      encouragementTip: 'Keep practising your gentle /r/ start.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Recorded',
        assessmentStatus: 'Pending Assessment',
        accuracy: null,
        durationSec: 5,
        hasAudio: true,
      }),
      starsEarned: 0,
      createdAt: daysAgo(1, 11, 5, now),
    },

    // ==================== STUDENT C: DEMO MEI ====================
    // 0 Valid Assessed results! 0 rewards!
    // 5 assigned activities: 0 Completed, 1 In Progress (Apple), 4 Not Started (Banana, Fish, School, Cat).
    // 2 Pending Assessment attempts on Apple -> demonstrates student with ONLY pending assessments & empty accuracy states!
    {
      id: 'demo-att-mei-01',
      studentId: DEMO_MEI_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] First practice recording submitted; waiting for pronunciation evaluation.',
      encouragementTip: 'Open wide and relaxed for the first sound in "Apple".',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Recorded',
        assessmentStatus: 'Pending Assessment',
        accuracy: null,
        durationSec: 4,
        hasAudio: true,
      }),
      starsEarned: 0,
      createdAt: daysAgo(2, 9, 30, now),
    },
    {
      id: 'demo-att-mei-02',
      studentId: DEMO_MEI_UUID,
      activityId: 'demo-act-apple',
      word: 'Apple',
      spokenText: 'apple',
      feedbackMessage: '[DEMO] Second practice recording queued for pronunciation evaluation.',
      encouragementTip: 'Press both lips softly together for /p/.',
      clarityLabel: encodeDemoAssessment({
        attemptStatus: 'Recorded',
        assessmentStatus: 'Pending Assessment',
        accuracy: null,
        durationSec: 4,
        hasAudio: false,
      }),
      starsEarned: 0,
      createdAt: daysAgo(1, 9, 40, now),
    },
  ];

  for (const att of demoAttempts) {
    await prisma.practiceAttempt.create({
      data: {
        ...att,
        activityId: demoActivityUuidByKey.get(att.activityId) ?? att.activityId,
      },
    });
  }

  console.log('Demo seed complete!');
  console.log(
    JSON.stringify(
      {
        demoTeacher: {
          email: DEMO_TEACHER_EMAIL,
          password: DEMO_TEACHER_PASSWORD,
        },
        demoClasses: demoClasses.map((c) => ({ id: c.id, code: c.classCode, name: c.name })),
        demoStudents: demoStudents.map((s) => ({
          id: s.id,
          studentId: s.studentId,
          name: s.name,
          classId: s.classId,
          stars: s.stars,
          badgesCount: s.badges.length,
        })),
        demoActivitiesCreated: demoActivities.length,
        demoCompletionRecordsCreated: completionEntries.length,
        demoPracticeAttemptsCreated: demoAttempts.length,
      },
      null,
      2,
    ),
  );
}

// Execute when invoked directly via CLI
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runDemoSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
