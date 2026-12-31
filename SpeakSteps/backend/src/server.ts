import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import type {
  StaffUser as PrismaStaffUser,
  Student as PrismaStudent,
  Classroom as PrismaClassroom,
  LessonActivity as PrismaLessonActivity,
  PronunciationTarget as PrismaPronunciationTarget,
  PracticeAttempt as PrismaPracticeAttempt,
} from './generated/prisma/client.ts';
import {
  ensureSeeded,
  getDatabaseDiagnostics,
  getPgPool,
  getPrisma,
  isDatabaseConfigured,
} from './lib/prisma.ts';
import { createPrismaProgressRepository } from './progress/repository.ts';
import { createProgressRouter } from './progress/routes.ts';
import { createAssessmentRouter } from './assessment/assessment.controller.ts';
import type {
  AccountStatus,
  AvatarKey,
  Classroom,
  LearningActivity,
  LearningLevel,
  PracticeAttempt,
  StaffUser,
  StudentAccessMethod,
  StudentDirectoryEntry,
  StudentPreferences,
  TextSizePref,
  UserRole,
} from './types.ts';
import { createPronunciationRouter } from './pronunciation/routes.ts';
import { createPrismaPronunciationRepository } from './pronunciation/repository.ts';
import { createMediaStorageFromEnv, LocalDiskMediaStorage } from './pronunciation/media.ts';
// M3: Lesson Planning, Accessibility & Motivation (self-contained modules)
import {
  isActivityForClass,
  listClassTeacherIds,
  listTeacherClassIds,
} from './shared/classTeachers.ts';
import { isUuid } from './shared/http.ts';
import {
  clampFontScale,
  DEFAULT_DAILY_GOAL_WORDS,
  toStudentDto,
  VALID_ACCESS_METHODS,
  VALID_AUDIO_MODES,
  VALID_AUDIO_SPEEDS,
  VALID_AVATARS,
  VALID_LEARNING_LEVELS,
  VALID_TEXT_SIZES,
} from './shared/studentDto.ts';
import { createPrismaStudentScope } from './shared/studentScope.ts';
import { createAccessibilityRouter } from './accessibility/routes.ts';
import { createPrismaAccessibilityRepository } from './accessibility/repository.ts';
import { createLessonRouter } from './lesson/routes.ts';
import { createPrismaLessonRepository } from './lesson/repository.ts';
import { createActivityCatalog } from './lesson/activityCatalog.ts';
import { createRewardsRouter } from './rewards/routes.ts';
import { createPrismaRewardRepository } from './rewards/repository.ts';
import { badgesToUnlock } from './rewards/service.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env first, and fall back to root SpeakSteps/.env if present
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const PORT = Number(process.env.PORT) || 3000;

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(secret, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const isValidUuid = isUuid;

interface TokenPayload {
  sub: string;
  role: UserRole;
  name: string;
  exp: number;
  accessMethod?: StudentAccessMethod;
  assistedBy?: string;
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.role || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function toStaffDto(user: PrismaStaffUser): StaffUser {
  return {
    id: user.id,
    name: user.name,
    displayName: user.displayName || user.name,
    personalEmail: user.personalEmail || '',
    email: user.email,
    role: (user.role === 'Administrator' ? 'Administrator' : 'Teacher') as 'Administrator' | 'Teacher',
    status: (user.status === 'Pending' || user.status === 'Inactive' ? user.status : 'Active') as AccountStatus,
    assignedClassIds: user.assignedClassIds,
    registeredAt: user.registeredAt,
  };
}

function toClassDto(cls: PrismaClassroom): Classroom {
  return {
    id: cls.id,
    classCode: cls.classCode,
    name: cls.name,
    teacherId: cls.teacherId,
    classType: cls.classType || '',
    createdAt: cls.createdAt.toISOString(),
  };
}

function toActivityDto(
  act: PrismaLessonActivity & { targets: PrismaPronunciationTarget[] },
): LearningActivity {
  const firstTarget = act.targets[0];
  return {
    id: act.id,
    word: firstTarget?.targetText || act.title,
    category: act.activityType,
    phonetic: firstTarget ? firstTarget.phonemes.join(' ') : '',
    articulationTip: firstTarget?.articulationGuidance || act.description,
    exampleSentence: act.description,
    classIds: act.classIds,
    createdBy: act.createdBy,
  };
}

function toAttemptDto(att: PrismaPracticeAttempt): PracticeAttempt {
  return {
    id: att.id,
    studentId: att.studentId,
    activityId: att.activityId,
    word: att.word,
    spokenText: att.spokenText,
    feedbackMessage: att.feedbackMessage,
    encouragementTip: att.encouragementTip,
    clarityLabel: att.clarityLabel,
    starsEarned: att.starsEarned,
    createdAt: att.createdAt.toISOString(),
  };
}

async function addActivityLog(account: string, action: string): Promise<void> {
  const prisma = getPrisma();
  const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  await prisma.activityLog.create({
    data: {
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      account,
      action,
      timestamp: `Today, ${timeStr}`,
    },
  });
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
}

async function hasActiveAdminWithPassword(): Promise<boolean> {
  const prisma = getPrisma();
  const admin = await prisma.staffUser.findFirst({
    where: {
      role: 'Administrator',
      status: 'Active',
      NOT: { passwordHash: '' },
    },
    select: { id: true },
  });
  return Boolean(admin);
}

interface AuthenticatedRequest extends Request {
  auth?: TokenPayload;
}

async function requireDatabase(_req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error:
        'Supabase database is not configured yet. Please add DATABASE_URL in Settings > Secrets and run the setup SQL.',
    });
    return;
  }

  const diag = getDatabaseDiagnostics();
  if (diag.hasBracketsPlaceholder) {
    res.status(503).json({
      error:
        'Your DATABASE_URL still contains "[YOUR-PASSWORD]". Replace it with your actual Supabase database password (without square brackets) in Settings > Secrets.',
    });
    return;
  }
  if (!diag.validUrl) {
    res.status(503).json({
      error:
        diag.protocol === 'http' || diag.protocol === 'https'
          ? 'DATABASE_URL looks like a web URL (https://). Please copy the PostgreSQL connection string (postgresql://...) from Supabase → Connect → Transaction/Session pooler.'
          : 'DATABASE_URL could not be parsed as a PostgreSQL URL. If your password contains @, #, or ?, please URL-encode those characters.',
    });
    return;
  }

  try {
    await ensureSeeded();
    next();
  } catch (error) {
    console.error('Database initialization error:', error);
    const errObj = error as {
      code?: unknown;
      message?: unknown;
      cause?: { code?: unknown; message?: unknown } | null;
    } | null;
    const code = typeof errObj?.code === 'string' ? errObj.code : '';
    const causeCode = typeof errObj?.cause?.code === 'string' ? errObj.cause.code : '';
    const msg = typeof errObj?.message === 'string' ? errObj.message : '';
    const causeMsg = typeof errObj?.cause?.message === 'string' ? errObj.cause.message : '';
    const combinedMsg = `${msg} ${causeMsg}`;

    let userMessage =
      'Could not connect to Supabase. Please check DATABASE_URL in Settings > Secrets.';

    if (code === 'P2021' || code === '42P01' || combinedMsg.includes('does not exist')) {
      userMessage =
        'Connected to Supabase, but the tables do not exist yet. Please run the SQL setup query in Supabase → SQL Editor.';
    } else if (
      code === '28P01' ||
      code === '28000' ||
      combinedMsg.includes('password authentication failed') ||
      combinedMsg.includes('Tenant or user not found')
    ) {
      userMessage =
        'Supabase authentication failed. Double-check your database username and password in DATABASE_URL (URL-encode special characters like @, #, ?).';
    } else if (
      diag.hostKind === 'supabase-direct' ||
      code === 'ETIMEDOUT' ||
      code === 'ENETUNREACH' ||
      code === 'EHOSTUNREACH' ||
      causeCode === 'ETIMEDOUT' ||
      causeCode === 'ENETUNREACH' ||
      combinedMsg.toLowerCase().includes('timeout')
    ) {
      userMessage =
        diag.hostKind === 'supabase-direct'
          ? 'Could not reach Supabase Direct host (db.*.supabase.co uses IPv6). In Supabase → Connect, copy the Session Pooler or Transaction Pooler URL (pooler.supabase.com) into DATABASE_URL in Settings > Secrets.'
          : `Connection to Supabase timed out (${causeCode || code || 'network timeout'}). In Supabase → Connect, use the Transaction Pooler (port 6543) or Session Pooler (port 5432) URL and verify your project is Active.`;
    } else if (code) {
      userMessage = `Could not initialize Supabase (${code}). Please check DATABASE_URL in Settings > Secrets.`;
    }

    res.status(503).json({ error: userMessage });
  }
}

function requireAuth(allowedRoles?: UserRole[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      return;
    }
    if (allowedRoles && !allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }

    try {
      if (!isValidUuid(payload.sub)) {
        res.status(401).json({ error: 'Invalid session identifier. Please sign in again.' });
        return;
      }
      const prisma = getPrisma();
      if (payload.role === 'Administrator' || payload.role === 'Teacher') {
        const staff = await prisma.staffUser.findUnique({ where: { id: payload.sub } });
        if (!staff || staff.status !== 'Active') {
          res.status(403).json({ error: 'This staff account is not active.' });
          return;
        }
      }
      if (payload.role === 'Student') {
        const stu = await prisma.student.findUnique({ where: { id: payload.sub } });
        if (!stu) {
          res.status(403).json({ error: 'Student profile not found.' });
          return;
        }
      }
      req.auth = payload;
      next();
    } catch (error) {
      console.error('Session verification database error:', error);
      res.status(500).json({ error: 'Unable to verify session right now.' });
    }
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      runtime: 'node.js',
      framework: 'express.js',
      protocol: 'rest-api',
      orm: 'prisma-7',
      databaseConfigured: isDatabaseConfigured(),
      databaseDiagnostics: getDatabaseDiagnostics(),
    });
  });

  // Pronunciation media: built before the DB gate so local-disk files (dev fallback) stay
  // reachable offline-first without a database round trip.
  const pronunciationStorage = createMediaStorageFromEnv(path.resolve(__dirname, '../uploads'));
  if (pronunciationStorage instanceof LocalDiskMediaStorage) {
    app.use(
      '/api/media',
      express.static(pronunciationStorage.rootDir, { fallthrough: false, immutable: true, maxAge: '365d' }),
    );
  }
  console.log(`Pronunciation media storage: ${pronunciationStorage?.name ?? 'not configured'}`);

  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    void requireDatabase(req, res, next);
  });

  // --- Auth Status & First-Run Admin Claim ---
  app.get('/api/auth/status', async (_req, res) => {
    try {
      const envAdminConfigured = getEnvAdminPassword().length > 0;
      const hasAdminAccount = await hasActiveAdminWithPassword();
      const needsAdminSetup = !envAdminConfigured && !hasAdminAccount;
      res.json({
        needsAdminSetup,
        envAdminConfigured,
        hasAdminAccount,
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Unable to check authentication status.' });
    }
  });

  app.post('/api/auth/setup-admin', async (req, res) => {
    try {
      const prisma = getPrisma();
      const envAdminConfigured = getEnvAdminPassword().length > 0;
      if (envAdminConfigured || (await hasActiveAdminWithPassword())) {
        res.status(409).json({
          error: 'Administrator account is already configured. Please use Staff Login.',
        });
        return;
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!name || name.length < 2 || name.length > 80) {
        res.status(400).json({ error: 'Please enter a valid Administrator name.' });
        return;
      }
      if (!email || !email.includes('@') || email.length > 120) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const existing = await prisma.staffUser.findUnique({ where: { email } });
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const newAdmin = await prisma.staffUser.create({
        data: {
          id: crypto.randomUUID(),
          name,
          email,
          role: 'Administrator',
          status: 'Active',
          assignedClassIds: [],
          registeredAt: new Date().toISOString().slice(0, 10),
          passwordHash: hashSecret(password),
        },
      });

      await addActivityLog(newAdmin.name, 'Initial Administrator account claimed');

      const token = signToken({
        sub: newAdmin.id,
        role: 'Administrator',
        name: newAdmin.name,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      });

      res.status(201).json({
        token,
        user: toStaffDto(newAdmin),
      });
    } catch (error) {
      console.error('Setup admin error:', error);
      res.status(500).json({ error: 'Failed to create Administrator account.' });
    }
  });

  // --- Staff Login ---
  app.post('/api/auth/staff-login', async (req, res) => {
    try {
      const prisma = getPrisma();
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Please enter both your email address and password.' });
        return;
      }

      const envAdminPwd = getEnvAdminPassword();
      let user = await prisma.staffUser.findUnique({ where: { email } });

      if (!user && envAdminPwd && safeEqualStrings(password, envAdminPwd)) {
        user = await prisma.staffUser.create({
          data: {
            id: crypto.randomUUID(),
            name: 'PPDK USM Administrator',
            email,
            role: 'Administrator',
            status: 'Active',
            assignedClassIds: [],
            registeredAt: new Date().toISOString().slice(0, 10),
            passwordHash: hashSecret(envAdminPwd),
          },
        });
      }

      if (!user) {
        res.status(401).json({
          error: 'Invalid email or password. Please check your details and try again.',
        });
        return;
      }

      if (user.status === 'Pending') {
        res.status(403).json({
          error:
            'Your teacher registration is pending Administrator approval. Once approved, you can sign in here.',
        });
        return;
      }

      if (user.status === 'Inactive') {
        res.status(403).json({
          error: 'Your staff account is currently inactive. Please contact your PPDK USM Administrator.',
        });
        return;
      }

      let passwordMatches = false;
      if (user.role === 'Administrator' && envAdminPwd && safeEqualStrings(password, envAdminPwd)) {
        passwordMatches = true;
      } else if (user.passwordHash) {
        passwordMatches = verifySecret(password, user.passwordHash);
      }

      if (!passwordMatches) {
        res.status(401).json({
          error: 'Invalid email or password. Please check your details and try again.',
        });
        return;
      }

      const role: UserRole = user.role === 'Administrator' ? 'Administrator' : 'Teacher';
      const token = signToken({
        sub: user.id,
        role,
        name: user.name,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      });

      res.json({
        token,
        user: toStaffDto(user),
      });
    } catch (error) {
      console.error('Staff login error:', error);
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  // --- Teacher Sign Up ---
  app.post('/api/auth/teacher-signup', async (req, res) => {
    try {
      const prisma = getPrisma();
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const inviteCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim() : '';

      if (!name || !email || !password || !inviteCode) {
        res.status(400).json({
          error: 'Please fill in all required fields, including your invitation code.',
        });
        return;
      }
      if (!email.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const settings = await prisma.portalSettings.findUnique({ where: { id: 'default' } });
      const activeInviteCode =
        settings?.teacherInviteCode || process.env.TEACHER_INVITE_CODE || 'PPDK-2026-TCH';

      if (!safeEqualStrings(inviteCode.toUpperCase(), activeInviteCode.toUpperCase())) {
        res.status(403).json({
          error:
            'Invalid Invitation / Verification Code. Please verify the code with your PPDK USM Administrator.',
        });
        return;
      }

      const existing = await prisma.staffUser.findUnique({ where: { email } });
      if (existing) {
        res.status(409).json({ error: 'An account with this email address already exists.' });
        return;
      }

      const newTeacher = await prisma.staffUser.create({
        data: {
          id: crypto.randomUUID(),
          name,
          email,
          role: 'Teacher',
          status: 'Pending',
          assignedClassIds: [],
          registeredAt: new Date().toISOString().slice(0, 10),
          passwordHash: hashSecret(password),
        },
      });

      await addActivityLog(newTeacher.name, 'Teacher registration submitted (pending approval)');

      res.status(201).json({
        message: 'Your teacher account is pending Administrator approval.',
        user: toStaffDto(newTeacher),
      });
    } catch (error) {
      console.error('Teacher sign-up error:', error);
      res.status(500).json({ error: 'Unable to submit registration right now.' });
    }
  });

  // --- Student Public Directory & PIN Login ---
  app.get('/api/auth/student-directory', async (_req, res) => {
    try {
      const prisma = getPrisma();
      const [students, classes] = await Promise.all([
        prisma.student.findMany({ orderBy: { studentId: 'asc' } }),
        prisma.classroom.findMany(),
      ]);
      const classMap = new Map(classes.map((c) => [c.id, c.name]));
      const directory: StudentDirectoryEntry[] = students.map((s) => ({
        id: s.id,
        studentId: s.studentId,
        name: s.name,
        avatar: (VALID_AVATARS.includes(s.avatar as AvatarKey) ? s.avatar : 'amina') as AvatarKey,
        classId: s.classId,
        className: classMap.get(s.classId) || 'No class assigned',
        pinSet: s.pinSet,
      }));
      res.json({ students: directory });
    } catch (error) {
      console.error('Student directory error:', error);
      res.status(500).json({ error: 'Unable to load student profiles.' });
    }
  });

  app.post('/api/auth/student-lookup', async (req, res) => {
    try {
      const prisma = getPrisma();
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().toLowerCase() : '';
      if (!query) {
        res.status(400).json({ error: 'Please type your account name or Student ID to continue.' });
        return;
      }

      const students = await prisma.student.findMany();
      const match = students.find(
        (s) =>
          s.name.toLowerCase() === query ||
          s.studentId.toLowerCase() === query ||
          s.name.toLowerCase().includes(query),
      );

      if (!match) {
        res.status(404).json({
          error:
            'We could not find that student profile. Please check your name or Student ID with your teacher.',
        });
        return;
      }

      const cls = match.classId
        ? await prisma.classroom.findUnique({ where: { id: match.classId } })
        : null;

      const entry: StudentDirectoryEntry = {
        id: match.id,
        studentId: match.studentId,
        name: match.name,
        avatar: (VALID_AVATARS.includes(match.avatar as AvatarKey)
          ? match.avatar
          : 'amina') as AvatarKey,
        classId: match.classId,
        className: cls ? cls.name : 'No class assigned',
        pinSet: match.pinSet,
      };

      res.json({ student: entry });
    } catch (error) {
      console.error('Student lookup error:', error);
      res.status(500).json({ error: 'Unable to search student profiles right now.' });
    }
  });

  app.post('/api/auth/student-login', async (req, res) => {
    try {
      const prisma = getPrisma();
      const studentRecordId =
        typeof req.body?.studentRecordId === 'string' ? req.body.studentRecordId : '';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

      if (!isValidUuid(studentRecordId) || !/^\d{4}$/.test(pin)) {
        res.status(400).json({ error: 'Please enter a valid 4-digit PIN.' });
        return;
      }

      const student = await prisma.student.findUnique({ where: { id: studentRecordId } });
      if (!student) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }

      let updatedStudent: PrismaStudent;
      if (!student.pinSet || !student.pinHash) {
        updatedStudent = await prisma.student.update({
          where: { id: student.id },
          data: {
            pinHash: hashSecret(pin),
            pinSet: true,
            accessMethod: 'PICTURE_PIN',
            lastAccessedAt: new Date(),
          },
        });
        await addActivityLog(student.name, 'Student profile activated with 4-digit PIN');
      } else {
        if (!verifySecret(pin, student.pinHash)) {
          res.status(401).json({
            error: 'Oops! That PIN did not match. Try again or ask your teacher for help.',
          });
          return;
        }
        updatedStudent = await prisma.student.update({
          where: { id: student.id },
          data: { accessMethod: 'PICTURE_PIN', lastAccessedAt: new Date() },
        });
      }

      const token = signToken({
        sub: updatedStudent.id,
        role: 'Student',
        name: updatedStudent.name,
        accessMethod: 'PICTURE_PIN',
        exp: Date.now() + 1000 * 60 * 60 * 8,
      });

      res.json({
        token,
        accessMethod: 'PICTURE_PIN' as StudentAccessMethod,
        student: toStudentDto(updatedStudent),
      });
    } catch (error) {
      console.error('Student login error:', error);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  // --- Current Session ---
  app.get('/api/auth/me', requireAuth(), async (req: AuthenticatedRequest, res) => {
    try {
      const prisma = getPrisma();
      const auth = req.auth!;
      if (auth.role === 'Student') {
        const stu = await prisma.student.findUnique({ where: { id: auth.sub } });
        if (!stu) {
          res.status(404).json({ error: 'Profile not found.' });
          return;
        }
        res.json({
          role: 'Student',
          accessMethod: auth.accessMethod ?? 'PICTURE_PIN',
          assistedBy: auth.assistedBy,
          student: toStudentDto(stu),
        });
        return;
      }
      const staff = await prisma.staffUser.findUnique({ where: { id: auth.sub } });
      if (!staff) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ role: staff.role, user: toStaffDto(staff) });
    } catch (error) {
      console.error('Auth me error:', error);
      res.status(500).json({ error: 'Unable to load session profile.' });
    }
  });

  app.post('/api/auth/signout', async (req, res) => {
    try {
      const header = req.headers.authorization;
      if (header && header.startsWith('Bearer ')) {
        const payload = verifyToken(header.slice('Bearer '.length).trim());
        if (payload?.name) {
          await addActivityLog(payload.name, 'Signed out of portal');
        }
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Sign out error:', error);
      res.status(500).json({ error: 'Unable to complete sign out.' });
    }
  });

  // --- Admin & Teacher Shared Workspace Data ---
  app.get(
    '/api/staff/workspace',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const auth = req.auth!;
        const currentUser = await prisma.staffUser.findUnique({ where: { id: auth.sub } });
        if (!currentUser) {
          res.status(404).json({ error: 'Account not found.' });
          return;
        }

        const [allStaff, allClasses, allStudents, activities, attempts, logs, permissions, settingsRow] =
          await Promise.all([
            prisma.staffUser.findMany({ orderBy: { createdAt: 'desc' } }),
            prisma.classroom.findMany({ orderBy: { createdAt: 'asc' } }),
            prisma.student.findMany({ orderBy: { studentId: 'asc' } }),
            prisma.lessonActivity.findMany({
              // Only count published lessons on staff dashboards.
              where:
                currentUser.role === 'Administrator'
                  ? { isPublished: true }
                  : { createdBy: currentUser.id, isPublished: true },
              orderBy: { createdAt: 'desc' },
              include: { targets: { orderBy: { orderIndex: 'asc' }, take: 1 } },
            }),
            prisma.practiceAttempt.findMany({ orderBy: { createdAt: 'desc' }, take: 40 }),
            prisma.activityLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
            prisma.rolePermission.findMany({ orderBy: { sortOrder: 'asc' } }),
            prisma.portalSettings.findUnique({ where: { id: 'default' } }),
          ]);

        const isAdmin = currentUser.role === 'Administrator';
        const visibleClasses = isAdmin
          ? allClasses
          : allClasses.filter(
              (c) =>
                c.teacherId === currentUser.id || currentUser.assignedClassIds.includes(c.id),
            );
        const visibleClassIds = new Set(visibleClasses.map((c) => c.id));

        const visibleStudents = isAdmin
          ? allStudents
          : allStudents.filter((s) => visibleClassIds.has(s.classId) || !s.classId);

        // Unassigned students are listed so teachers can add them to a class, but not tracked.
        const visibleStudentIds = new Set(
          visibleStudents.filter((s) => visibleClassIds.has(s.classId)).map((s) => s.id),
        );
        const visibleAttempts = isAdmin
          ? attempts
          : attempts.filter((a) => visibleStudentIds.has(a.studentId));

        res.json({
          currentUser: toStaffDto(currentUser),
          staffUsers: isAdmin
            ? allStaff.map(toStaffDto)
            : allStaff.filter((u) => u.role === 'Teacher').map(toStaffDto),
          classes: visibleClasses.map(toClassDto),
          allClasses: allClasses.map(toClassDto),
          students: visibleStudents.map((s) => toStudentDto(s)),
          activities: activities.map(toActivityDto),
          attempts: visibleAttempts.map(toAttemptDto),
          activityLogs: isAdmin
            ? logs.map((l) => ({
                id: l.id,
                account: l.account,
                action: l.action,
                timestamp: l.timestamp,
              }))
            : [],
          permissions: permissions.map((p) => ({
            id: p.id,
            capability: p.capability,
            admin: p.admin,
            teacher: p.teacher,
            student: p.student,
          })),
          settings: isAdmin
            ? {
                institutionName: settingsRow?.institutionName || 'PPDK Universiti Sains Malaysia',
                teacherInviteCode: settingsRow?.teacherInviteCode || 'PPDK-2026-TCH',
              }
            : {
                institutionName: settingsRow?.institutionName || 'PPDK Universiti Sains Malaysia',
                teacherInviteCode: '',
              },
        });
      } catch (error) {
        console.error('Staff workspace error:', error);
        res.status(500).json({ error: 'Unable to load workspace data.' });
      }
    },
  );

  // --- Admin: User Management ---
  app.post(
    '/api/admin/users',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const displayName =
          typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const role = req.body?.role === 'Administrator' ? 'Administrator' : 'Teacher';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const assignedClassIds: string[] = Array.isArray(req.body?.assignedClassIds)
          ? req.body.assignedClassIds.filter((id: unknown): id is string => typeof id === 'string')
          : [];

        if (!name || !email || !email.includes('@')) {
          res.status(400).json({ error: 'Please provide a valid full name and email address.' });
          return;
        }
        if (password.length < 8) {
          res.status(400).json({ error: 'Please set a password of at least 8 characters.' });
          return;
        }
        const existing = await prisma.staffUser.findUnique({ where: { email } });
        if (existing) {
          res.status(409).json({ error: 'An account with this email already exists.' });
          return;
        }

        const newUser = await prisma.staffUser.create({
          data: {
            id: crypto.randomUUID(),
            name,
            displayName,
            email,
            role,
            status: 'Active',
            assignedClassIds,
            registeredAt: new Date().toISOString().slice(0, 10),
            passwordHash: hashSecret(password),
          },
        });

        if (role === 'Teacher' && assignedClassIds.length > 0) {
          // Detach these classes from any other teacher so Classroom.teacherId & assignedClassIds stay in sync.
          const otherTeachers = await prisma.staffUser.findMany({
            where: {
              id: { not: newUser.id },
              assignedClassIds: { hasSome: assignedClassIds },
            },
          });
          for (const other of otherTeachers) {
            await prisma.staffUser.update({
              where: { id: other.id },
              data: {
                assignedClassIds: other.assignedClassIds.filter(
                  (id) => !assignedClassIds.includes(id),
                ),
              },
            });
          }
          await prisma.classroom.updateMany({
            where: { id: { in: assignedClassIds } },
            data: { teacherId: newUser.id },
          });
        }

        await addActivityLog(newUser.name, `${role} account created by ${req.auth!.name}`);
        res.status(201).json({ user: toStaffDto(newUser) });
      } catch (error) {
        console.error('Create user error:', error);
        res.status(500).json({ error: 'Unable to create user account.' });
      }
    },
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const userId = String(req.params.id);
        if (!isValidUuid(userId)) {
          res.status(404).json({ error: 'User account not found.' });
          return;
        }
        const user = await prisma.staffUser.findUnique({ where: { id: userId } });
        if (!user) {
          res.status(404).json({ error: 'User account not found.' });
          return;
        }

        const updateData: {
          name?: string;
          displayName?: string;
          email?: string;
          role?: string;
          status?: string;
          passwordHash?: string;
          assignedClassIds?: string[];
        } = {};

        if (typeof req.body?.name === 'string' && req.body.name.trim()) {
          updateData.name = req.body.name.trim();
        }
        if (typeof req.body?.displayName === 'string') {
          updateData.displayName = req.body.displayName.trim();
        }
        if (typeof req.body?.email === 'string' && req.body.email.trim().includes('@')) {
          const nextEmail = req.body.email.trim().toLowerCase();
          const conflict = await prisma.staffUser.findFirst({
            where: { email: nextEmail, NOT: { id: user.id } },
          });
          if (conflict) {
            res.status(409).json({ error: 'Another user already uses that email address.' });
            return;
          }
          updateData.email = nextEmail;
        }
        if (req.body?.role === 'Administrator' || req.body?.role === 'Teacher') {
          updateData.role = req.body.role;
        }
        if (
          req.body?.status === 'Active' ||
          req.body?.status === 'Inactive' ||
          req.body?.status === 'Pending'
        ) {
          if (user.id === req.auth!.sub && req.body.status !== 'Active') {
            res
              .status(400)
              .json({ error: 'You cannot deactivate your own currently signed-in account.' });
            return;
          }
          updateData.status = req.body.status;
        }
        let passwordUpdated = false;
        if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
          if (req.body.password.length < 6) {
            res.status(400).json({ error: 'Password must be at least 6 characters long.' });
            return;
          }
          updateData.passwordHash = hashSecret(req.body.password);
          passwordUpdated = true;
        }
        const effectiveRole = updateData.role ?? user.role;
        if (effectiveRole === 'Administrator') {
          if (user.assignedClassIds.length > 0 || Array.isArray(req.body?.assignedClassIds)) {
            updateData.assignedClassIds = [];
          }
          await prisma.classroom.updateMany({
            where: { teacherId: user.id },
            data: { teacherId: '' },
          });
        } else if (Array.isArray(req.body?.assignedClassIds)) {
          const rawIds: string[] = req.body.assignedClassIds.filter(
            (id: unknown): id is string => typeof id === 'string' && id.trim() !== '',
          );
          const nextIds: string[] = [...new Set(rawIds)];
          updateData.assignedClassIds = nextIds;

          await prisma.classroom.updateMany({
            where: { teacherId: user.id, id: { notIn: nextIds } },
            data: { teacherId: '' },
          });
          if (nextIds.length > 0) {
            const otherTeachers = await prisma.staffUser.findMany({
              where: {
                id: { not: user.id },
                assignedClassIds: { hasSome: nextIds },
              },
            });
            for (const other of otherTeachers) {
              await prisma.staffUser.update({
                where: { id: other.id },
                data: {
                  assignedClassIds: other.assignedClassIds.filter((id) => !nextIds.includes(id)),
                },
              });
            }
            await prisma.classroom.updateMany({
              where: { id: { in: nextIds } },
              data: { teacherId: user.id },
            });
          }
        }

        const updated = await prisma.staffUser.update({
          where: { id: user.id },
          data: updateData,
        });

        if (passwordUpdated) {
          await prisma.activityLog.deleteMany({
            where: {
              action: {
                contains: `Password reset requested (${updated.email}`,
                mode: 'insensitive',
              },
            },
          });
        }

        await addActivityLog(
          updated.displayName || updated.name,
          passwordUpdated
            ? `Password reset by ${req.auth!.name}`
            : `Account updated (${updated.status}) by ${req.auth!.name}`,
        );
        res.json({ user: toStaffDto(updated) });
      } catch (error) {
        console.error('Update user error:', error);
        res.status(500).json({ error: 'Unable to update user account.' });
      }
    },
  );

  app.delete(
    '/api/admin/users/:id',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const userId = String(req.params.id);
        if (!isValidUuid(userId)) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        if (userId === req.auth!.sub) {
          res
            .status(400)
            .json({ error: 'You cannot delete your own active Administrator account.' });
          return;
        }
        const existing = await prisma.staffUser.findUnique({ where: { id: userId } });
        if (!existing) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }

        await prisma.staffUser.delete({ where: { id: userId } });
        await prisma.classroom.updateMany({
          where: { teacherId: userId },
          data: { teacherId: '' },
        });
        await addActivityLog(existing.name, `Account removed by ${req.auth!.name}`);
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete user error:', error);
        res.status(500).json({ error: 'Unable to delete user account.' });
      }
    },
  );

  // --- Admin: Role Permissions & Settings ---
  app.put(
    '/api/admin/permissions',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const incoming = req.body?.permissions;
        if (!Array.isArray(incoming)) {
          res.status(400).json({ error: 'Invalid permissions payload.' });
          return;
        }

        const existingRows = await prisma.rolePermission.findMany({
          orderBy: { sortOrder: 'asc' },
        });

        await prisma.$transaction(
          existingRows.map((row) => {
            const updated = incoming.find(
              (item: unknown) =>
                Boolean(item) &&
                typeof item === 'object' &&
                (item as { id?: string }).id === row.id,
            ) as { admin?: unknown; teacher?: unknown; student?: unknown } | undefined;

            if (!updated) {
              return prisma.rolePermission.update({
                where: { id: row.id },
                data: { admin: row.admin, teacher: row.teacher, student: row.student },
              });
            }
            return prisma.rolePermission.update({
              where: { id: row.id },
              data: {
                admin: Boolean(updated.admin),
                teacher: Boolean(updated.teacher),
                student: Boolean(updated.student),
              },
            });
          }),
        );

        const refreshed = await prisma.rolePermission.findMany({
          orderBy: { sortOrder: 'asc' },
        });
        await addActivityLog(req.auth!.name, 'Updated role & permission matrix');
        res.json({
          permissions: refreshed.map((p) => ({
            id: p.id,
            capability: p.capability,
            admin: p.admin,
            teacher: p.teacher,
            student: p.student,
          })),
        });
      } catch (error) {
        console.error('Update permissions error:', error);
        res.status(500).json({ error: 'Unable to update permissions.' });
      }
    },
  );

  app.patch(
    '/api/staff/settings',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const user = await prisma.staffUser.findUnique({ where: { id: req.auth!.sub } });
        if (!user) {
          res.status(404).json({ error: 'Account not found.' });
          return;
        }

        const nextFullName =
          typeof req.body?.fullName === 'string' && req.body.fullName.trim()
            ? req.body.fullName.trim()
            : user.name;
        const nextDisplayName =
          typeof req.body?.displayName === 'string'
            ? req.body.displayName.trim()
            : user.displayName;
        const nextPersonalEmail =
          typeof req.body?.personalEmail === 'string'
            ? req.body.personalEmail.trim().toLowerCase()
            : user.personalEmail;

        const updatedUser = await prisma.staffUser.update({
          where: { id: user.id },
          data: {
            name: nextFullName,
            displayName: nextDisplayName,
            personalEmail: nextPersonalEmail,
          },
        });

        let settingsRow = await prisma.portalSettings.findUnique({ where: { id: 'default' } });
        if (user.role === 'Administrator') {
          const nextInvite =
            typeof req.body?.teacherInviteCode === 'string' && req.body.teacherInviteCode.trim()
              ? req.body.teacherInviteCode.trim().toUpperCase()
              : settingsRow?.teacherInviteCode || 'PPDK-2026-TCH';
          const nextInst =
            typeof req.body?.institutionName === 'string' && req.body.institutionName.trim()
              ? req.body.institutionName.trim()
              : settingsRow?.institutionName || 'PPDK Universiti Sains Malaysia';

          settingsRow = await prisma.portalSettings.upsert({
            where: { id: 'default' },
            update: {
              teacherInviteCode: nextInvite,
              institutionName: nextInst,
            },
            create: {
              id: 'default',
              teacherInviteCode: nextInvite,
              institutionName: nextInst,
            },
          });
        }

        res.json({
          user: toStaffDto(updatedUser),
          settings: {
            institutionName: settingsRow?.institutionName || 'PPDK Universiti Sains Malaysia',
            teacherInviteCode:
              user.role === 'Administrator'
                ? settingsRow?.teacherInviteCode || 'PPDK-2026-TCH'
                : '',
          },
        });
      } catch (error) {
        console.error('Update settings error:', error);
        res.status(500).json({ error: 'Unable to save settings.' });
      }
    },
  );

  app.post(
    '/api/staff/change-password',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const currentPassword =
          typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
        const newPassword =
          typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

        if (!currentPassword || !newPassword) {
          res.status(400).json({ error: 'Current password and new password are required.' });
          return;
        }
        if (newPassword.length < 6) {
          res.status(400).json({ error: 'New password must be at least 6 characters long.' });
          return;
        }

        const user = await prisma.staffUser.findUnique({ where: { id: req.auth!.sub } });
        if (!user) {
          res.status(404).json({ error: 'Account not found.' });
          return;
        }
        if (!verifySecret(currentPassword, user.passwordHash)) {
          res.status(400).json({ error: 'Current password is incorrect.' });
          return;
        }

        await prisma.staffUser.update({
          where: { id: user.id },
          data: { passwordHash: hashSecret(newPassword) },
        });
        await addActivityLog(user.name, 'Updated account password');
        res.json({ ok: true });
      } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({ error: 'Unable to change password.' });
      }
    },
  );

  // Public: teacher requests a password reset message to the admin
  app.post('/api/staff/forgot-password', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid account email address.' });
        return;
      }
      const prisma = getPrisma();
      const user = await prisma.staffUser.findUnique({ where: { email } });
      if (user) {
        const contactNote = user.personalEmail
          ? `Personal email: ${user.personalEmail}`
          : 'No personal email saved yet';
        await addActivityLog(
          user.displayName || user.name,
          `Password reset requested (${user.email} · ${contactNote})`,
        );
      } else {
        await addActivityLog(
          email,
          'Password reset requested (email not matched to an active staff account)',
        );
      }
      res.json({
        ok: true,
        message:
          'Message sent to the admin. They will send your new password to your personal email.',
      });
    } catch (error) {
      console.error('Forgot password request error:', error);
      res.status(500).json({ error: 'Unable to send reset request right now.' });
    }
  });

  // Public: student requests a PIN reset message to the admin
  app.post('/api/student/forgot-pin', async (req, res) => {
    try {
      const studentRecordId =
        typeof req.body?.studentRecordId === 'string' ? req.body.studentRecordId.trim() : '';
      if (!isValidUuid(studentRecordId)) {
        res.status(400).json({ error: 'Student profile not found.' });
        return;
      }
      const prisma = getPrisma();
      const stu = await prisma.student.findUnique({ where: { id: studentRecordId } });
      if (!stu) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }
      const contactNote = stu.personalEmail
        ? `Personal email: ${stu.personalEmail}`
        : 'No personal email saved yet';
      await addActivityLog(
        `${stu.name} (${stu.studentId})`,
        `PIN reset requested (${stu.studentId} · ${contactNote})`,
      );
      res.json({
        ok: true,
        message:
          'Message sent to the admin! They will send your new PIN number to your personal email.',
      });
    } catch (error) {
      console.error('Forgot PIN request error:', error);
      res.status(500).json({ error: 'Unable to send message right now.' });
    }
  });

  app.delete(
    '/api/admin/password-reset-requests/:logId',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const logId = String(req.params.logId);
        const existing = await prisma.activityLog.findUnique({ where: { id: logId } });
        const lower = existing?.action.toLowerCase() ?? '';
        if (
          !existing ||
          (!lower.includes('password reset requested') && !lower.includes('pin reset requested'))
        ) {
          res.status(404).json({ error: 'Reset request not found.' });
          return;
        }
        await prisma.activityLog.delete({ where: { id: logId } });
        await addActivityLog(
          existing.account,
          `Reset request marked resolved by ${req.auth!.name}`,
        );
        res.json({ ok: true });
      } catch (error) {
        console.error('Resolve reset request error:', error);
        res.status(500).json({ error: 'Unable to resolve reset request.' });
      }
    },
  );

  // --- Classes CRUD (Admin & Teacher) ---
  app.post(
    '/api/staff/classes',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const classCode =
          typeof req.body?.classCode === 'string' ? req.body.classCode.trim().toUpperCase() : '';
        const classType =
          typeof req.body?.classType === 'string' ? req.body.classType.trim().slice(0, 80) : '';
        let teacherId = typeof req.body?.teacherId === 'string' ? req.body.teacherId : '';

        if (!name || !classCode) {
          res.status(400).json({ error: 'Class Name and Class ID are required.' });
          return;
        }
        if (req.auth!.role === 'Teacher') {
          teacherId = req.auth!.sub;
        }

        const existingCode = await prisma.classroom.findUnique({ where: { classCode } });
        if (existingCode) {
          res.status(409).json({ error: 'A classroom with that Class ID already exists.' });
          return;
        }

        if (teacherId && !isValidUuid(teacherId)) {
          res.status(400).json({ error: 'Invalid teacher identifier.' });
          return;
        }

        const newClass = await prisma.classroom.create({
          data: {
            id: `cls-${crypto.randomUUID().slice(0, 8)}`,
            name,
            classCode,
            classType,
            teacherId,
          },
        });

        if (teacherId) {
          const teacher = await prisma.staffUser.findUnique({ where: { id: teacherId } });
          if (teacher && !teacher.assignedClassIds.includes(newClass.id)) {
            await prisma.staffUser.update({
              where: { id: teacher.id },
              data: { assignedClassIds: [...teacher.assignedClassIds, newClass.id] },
            });
          }
        }

        await addActivityLog(newClass.name, `Classroom created by ${req.auth!.name}`);
        res.status(201).json({ classroom: toClassDto(newClass) });
      } catch (error) {
        console.error('Create class error:', error);
        res.status(500).json({ error: 'Unable to create classroom.' });
      }
    },
  );

  app.patch(
    '/api/staff/classes/:id',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const classId = String(req.params.id);
        const cls = await prisma.classroom.findUnique({ where: { id: classId } });
        if (!cls) {
          res.status(404).json({ error: 'Classroom not found.' });
          return;
        }
        if (req.auth!.role === 'Teacher') {
          const ownClassIds = await listTeacherClassIds(prisma, req.auth!.sub);
          if (!ownClassIds.includes(cls.id)) {
            res.status(403).json({ error: 'Teachers can only edit their assigned classrooms.' });
            return;
          }
        }

        const updateData: { name?: string; classCode?: string; classType?: string; teacherId?: string } = {};
        if (typeof req.body?.name === 'string' && req.body.name.trim()) {
          updateData.name = req.body.name.trim();
        }
        if (typeof req.body?.classCode === 'string' && req.body.classCode.trim()) {
          updateData.classCode = req.body.classCode.trim().toUpperCase();
        }
        if (typeof req.body?.classType === 'string') {
          updateData.classType = req.body.classType.trim().slice(0, 80);
        }

        if (req.auth!.role === 'Administrator' && typeof req.body?.teacherId === 'string') {
          const nextTeacherId = req.body.teacherId.trim();
          if (nextTeacherId && !isValidUuid(nextTeacherId)) {
            res.status(400).json({ error: 'Invalid teacher identifier.' });
            return;
          }
          // Remove this class from all previous teachers' assignedClassIds
          const previousTeachers = await prisma.staffUser.findMany({
            where: { assignedClassIds: { has: cls.id } },
          });
          for (const prev of previousTeachers) {
            if (prev.id === nextTeacherId) continue;
            await prisma.staffUser.update({
              where: { id: prev.id },
              data: {
                assignedClassIds: prev.assignedClassIds.filter((id) => id !== cls.id),
              },
            });
          }
          updateData.teacherId = nextTeacherId;
          if (nextTeacherId) {
            const nextTeacher = await prisma.staffUser.findUnique({
              where: { id: nextTeacherId },
            });
            if (nextTeacher && !nextTeacher.assignedClassIds.includes(cls.id)) {
              await prisma.staffUser.update({
                where: { id: nextTeacher.id },
                data: {
                  assignedClassIds: [...nextTeacher.assignedClassIds, cls.id],
                },
              });
            }
          }
        }

        if (Array.isArray(req.body?.memberStudentIds)) {
          const memberIds: string[] = req.body.memberStudentIds.filter(
            (id: unknown): id is string => typeof id === 'string',
          );
          if (req.auth!.role === 'Teacher' && memberIds.length > 0) {
            // Teachers may add unassigned students or move their own, never take another teacher's.
            const ownClassIds = await listTeacherClassIds(prisma, req.auth!.sub);
            const foreign = await prisma.student.count({
              where: { id: { in: memberIds }, classId: { notIn: ['', cls.id, ...ownClassIds] } },
            });
            if (foreign > 0) {
              res.status(403).json({ error: "You cannot add students from another teacher's class." });
              return;
            }
          }
          await prisma.student.updateMany({
            where: { classId: cls.id, id: { notIn: memberIds } },
            data: { classId: '' },
          });
          if (memberIds.length > 0) {
            await prisma.student.updateMany({
              where: { id: { in: memberIds } },
              data: { classId: cls.id },
            });
          }
        }

        const updatedClass = await prisma.classroom.update({
          where: { id: cls.id },
          data: updateData,
        });

        await addActivityLog(updatedClass.name, `Classroom updated by ${req.auth!.name}`);
        res.json({ classroom: toClassDto(updatedClass) });
      } catch (error) {
        console.error('Update class error:', error);
        res.status(500).json({ error: 'Unable to update classroom.' });
      }
    },
  );

  app.delete(
    '/api/staff/classes/:id',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const classId = String(req.params.id);
        const cls = await prisma.classroom.findUnique({ where: { id: classId } });
        if (!cls) {
          res.status(404).json({ error: 'Classroom not found.' });
          return;
        }

        // Unassign enrolled students, remove class from teachers, drop class lesson assignments
        await prisma.student.updateMany({
          where: { classId: cls.id },
          data: { classId: '' },
        });
        const teachersWithClass = await prisma.staffUser.findMany({
          where: { assignedClassIds: { has: cls.id } },
        });
        for (const teacher of teachersWithClass) {
          await prisma.staffUser.update({
            where: { id: teacher.id },
            data: {
              assignedClassIds: teacher.assignedClassIds.filter((id) => id !== cls.id),
            },
          });
        }
        await prisma.lessonAssignment.deleteMany({
          where: { classId: cls.id },
        });

        await prisma.classroom.delete({ where: { id: cls.id } });
        await addActivityLog(cls.name, `Classroom deleted by ${req.auth!.name}`);
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete class error:', error);
        res.status(500).json({ error: 'Unable to delete classroom.' });
      }
    },
  );

  // --- Students CRUD (Admin & Teacher) ---
  app.post(
    '/api/staff/students',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const classId = typeof req.body?.classId === 'string' ? req.body.classId : '';
        const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
        const avatar: AvatarKey = VALID_AVATARS.includes(req.body?.avatar)
          ? req.body.avatar
          : 'amina';

        if (!name || !/^\d{4}$/.test(pin)) {
          res.status(400).json({
            error: 'Please provide Student Name and a valid 4-digit numeric PIN.',
          });
          return;
        }
        if (req.auth!.role === 'Teacher' && classId) {
          const ownClassIds = await listTeacherClassIds(prisma, req.auth!.sub);
          if (!ownClassIds.includes(classId)) {
            res
              .status(403)
              .json({ error: 'Teachers can only add students to their own assigned classes.' });
            return;
          }
        }

        // Auto-generate sequential Student ID (e.g. STU-109 -> STU-110)
        const existingIds = await prisma.student.findMany({ select: { studentId: true } });
        let maxNum = 100;
        for (const row of existingIds) {
          const m = /^STU-(\d+)$/i.exec(row.studentId);
          if (m) {
            const n = Number.parseInt(m[1], 10);
            if (n > maxNum) maxNum = n;
          }
        }
        const studentId = `STU-${maxNum + 1}`;

        const prefsRaw = req.body?.preferences || {};
        const textSize: TextSizePref = VALID_TEXT_SIZES.includes(prefsRaw.textSize)
          ? prefsRaw.textSize
          : 'Large (Recommended)';
        const preferences: StudentPreferences = {
          textSize,
          audioSpeed: VALID_AUDIO_SPEEDS.includes(prefsRaw.audioSpeed)
            ? prefsRaw.audioSpeed
            : 'Slow & Clear (0.85x)',
          soundEnabled: typeof prefsRaw.soundEnabled === 'boolean' ? prefsRaw.soundEnabled : true,
          highContrast:
            typeof prefsRaw.highContrast === 'boolean' ? prefsRaw.highContrast : false,
          reducedMotion:
            typeof prefsRaw.reducedMotion === 'boolean' ? prefsRaw.reducedMotion : true,
          textToSpeechEnabled:
            typeof prefsRaw.textToSpeechEnabled === 'boolean' ? prefsRaw.textToSpeechEnabled : true,
          preferredAudioMode: VALID_AUDIO_MODES.includes(prefsRaw.preferredAudioMode)
            ? prefsRaw.preferredAudioMode
            : 'BOTH',
          fontScale: clampFontScale(prefsRaw.fontScale, textSize),
        };
        const learningLevel: LearningLevel = VALID_LEARNING_LEVELS.includes(req.body?.learningLevel)
          ? req.body.learningLevel
          : 'BEGINNER';
        const individualGoals =
          typeof req.body?.individualGoals === 'string'
            ? req.body.individualGoals.trim().slice(0, 1000)
            : '';
        const accessMethod: StudentAccessMethod = VALID_ACCESS_METHODS.includes(
          req.body?.accessMethod,
        )
          ? req.body.accessMethod
          : 'PICTURE_PIN';
        const dailyGoalWords =
          typeof req.body?.dailyGoalWords === 'number' &&
          Number.isInteger(req.body.dailyGoalWords) &&
          req.body.dailyGoalWords >= 1 &&
          req.body.dailyGoalWords <= 100
            ? req.body.dailyGoalWords
            : DEFAULT_DAILY_GOAL_WORDS;

        const newStudent = await prisma.student.create({
          data: {
            id: crypto.randomUUID(),
            studentId,
            name,
            fullName: typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '',
            age:
              typeof req.body?.age === 'number' && Number.isInteger(req.body.age) && req.body.age > 0 && req.body.age < 120
                ? req.body.age
                : null,
            status: 'Active',
            authReference: studentId,
            classId,
            avatar,
            pinSet: true,
            pinHash: hashSecret(pin),
            personalEmail:
              typeof req.body?.personalEmail === 'string'
                ? req.body.personalEmail.trim().toLowerCase()
                : '',
            guardianContact:
              typeof req.body?.guardianContact === 'string' ? req.body.guardianContact.trim() : '',
            teacherNotes:
              typeof req.body?.teacherNotes === 'string' ? req.body.teacherNotes.trim() : '',
            learningLevel,
            individualGoals,
            accessMethod,
            stars: 0,
            badges: [],
            dailyGoalWords,
            wordsCompletedToday: 0,
            prefTextSize: preferences.textSize,
            prefAudioSpeed: preferences.audioSpeed,
            prefSoundEnabled: preferences.soundEnabled,
            prefHighContrast: preferences.highContrast,
            prefReducedMotion: preferences.reducedMotion,
            prefTextToSpeech: preferences.textToSpeechEnabled,
            prefAudioMode: preferences.preferredAudioMode,
            prefFontScale: preferences.fontScale,
          },
        });

        await addActivityLog(
          newStudent.name,
          `Student profile (${newStudent.studentId}) created by ${req.auth!.name}`,
        );
        res.status(201).json({ student: toStudentDto(newStudent) });
      } catch (error) {
        console.error('Create student error:', error);
        res.status(500).json({ error: 'Unable to create student profile.' });
      }
    },
  );

  app.patch(
    '/api/staff/students/:id',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const id = String(req.params.id);
        if (!isValidUuid(id)) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        const stu = await prisma.student.findUnique({ where: { id } });
        if (!stu) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }

        if (req.auth!.role === 'Teacher') {
          const allowedClasses = new Set(await listTeacherClassIds(prisma, req.auth!.sub));
          if (stu.classId && !allowedClasses.has(stu.classId)) {
            res
              .status(403)
              .json({ error: 'Teachers can only edit students in their assigned classes.' });
            return;
          }
          if (
            typeof req.body?.classId === 'string' &&
            req.body.classId !== '' &&
            !allowedClasses.has(req.body.classId)
          ) {
            res
              .status(403)
              .json({ error: 'Teachers can only assign students to their own classes.' });
            return;
          }
        }

        const updateData: {
          name?: string;
          fullName?: string;
          age?: number | null;
          studentId?: string;
          authReference?: string;
          classId?: string;
          avatar?: string;
          personalEmail?: string;
          guardianContact?: string;
          teacherNotes?: string;
          learningLevel?: string;
          individualGoals?: string;
          accessMethod?: string;
          dailyGoalWords?: number;
          pinHash?: string;
          pinSet?: boolean;
          prefTextSize?: string;
          prefAudioSpeed?: string;
          prefSoundEnabled?: boolean;
          prefHighContrast?: boolean;
          prefReducedMotion?: boolean;
          prefTextToSpeech?: boolean;
          prefAudioMode?: string;
          prefFontScale?: number;
          lastAccessedAt: Date;
        } = { lastAccessedAt: new Date() };

        if (typeof req.body?.name === 'string' && req.body.name.trim()) {
          updateData.name = req.body.name.trim();
        }
        if (typeof req.body?.fullName === 'string') {
          updateData.fullName = req.body.fullName.trim();
        }
        if (req.body?.age !== undefined) {
          if (req.body.age === null || req.body.age === '') {
            updateData.age = null;
          } else {
            const parsedAge = Number(req.body.age);
            if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
              res.status(400).json({ error: 'Age must be a whole number between 1 and 120.' });
              return;
            }
            updateData.age = parsedAge;
          }
        }
        if (typeof req.body?.studentId === 'string' && req.body.studentId.trim()) {
          const nextId = req.body.studentId.trim().toUpperCase();
          const conflict = await prisma.student.findFirst({
            where: { studentId: nextId, NOT: { id: stu.id } },
          });
          if (conflict) {
            res.status(409).json({ error: 'Another student already uses that Student ID.' });
            return;
          }
          updateData.studentId = nextId;
          updateData.authReference = nextId;
        }
        if (typeof req.body?.classId === 'string') {
          updateData.classId = req.body.classId;
        }
        if (VALID_AVATARS.includes(req.body?.avatar)) {
          updateData.avatar = req.body.avatar;
        }
        if (typeof req.body?.personalEmail === 'string') {
          updateData.personalEmail = req.body.personalEmail.trim().toLowerCase();
        }
        if (typeof req.body?.guardianContact === 'string') {
          updateData.guardianContact = req.body.guardianContact.trim();
        }
        if (typeof req.body?.teacherNotes === 'string') {
          updateData.teacherNotes = req.body.teacherNotes.trim();
        }
        if (VALID_LEARNING_LEVELS.includes(req.body?.learningLevel)) {
          updateData.learningLevel = req.body.learningLevel;
        }
        if (typeof req.body?.individualGoals === 'string') {
          updateData.individualGoals = req.body.individualGoals.trim().slice(0, 1000);
        }
        if (VALID_ACCESS_METHODS.includes(req.body?.accessMethod)) {
          updateData.accessMethod = req.body.accessMethod;
        }
        if (req.body?.dailyGoalWords !== undefined && req.body?.dailyGoalWords !== '') {
          const parsedGoal = Number(req.body.dailyGoalWords);
          if (Number.isInteger(parsedGoal) && parsedGoal >= 0 && parsedGoal <= 100) {
            updateData.dailyGoalWords = parsedGoal;
          }
        }
        let pinUpdated = false;
        if (typeof req.body?.pin === 'string' && req.body.pin.trim() !== '') {
          const newPin = req.body.pin.trim();
          if (!/^\d{4}$/.test(newPin)) {
            res.status(400).json({ error: 'Student PIN must be exactly 4 digits.' });
            return;
          }
          updateData.pinHash = hashSecret(newPin);
          updateData.pinSet = true;
          pinUpdated = true;
        }
        if (req.body?.preferences && typeof req.body.preferences === 'object') {
          const p = req.body.preferences;
          if (VALID_TEXT_SIZES.includes(p.textSize)) {
            updateData.prefTextSize = p.textSize;
            if (p.fontScale === undefined) {
              updateData.prefFontScale = clampFontScale(undefined, p.textSize);
            }
          }
          if (VALID_AUDIO_SPEEDS.includes(p.audioSpeed)) updateData.prefAudioSpeed = p.audioSpeed;
          if (typeof p.soundEnabled === 'boolean') updateData.prefSoundEnabled = p.soundEnabled;
          if (typeof p.highContrast === 'boolean') updateData.prefHighContrast = p.highContrast;
          if (typeof p.reducedMotion === 'boolean') updateData.prefReducedMotion = p.reducedMotion;
          if (typeof p.textToSpeechEnabled === 'boolean') {
            updateData.prefTextToSpeech = p.textToSpeechEnabled;
          }
          if (VALID_AUDIO_MODES.includes(p.preferredAudioMode)) {
            updateData.prefAudioMode = p.preferredAudioMode;
          }
          if (p.fontScale !== undefined) {
            const num = Number(p.fontScale);
            if (Number.isFinite(num) && num >= 0.85 && num <= 1.5) {
              updateData.prefFontScale = Math.round(num * 1000) / 1000;
            }
          }
        }

        const updated = await prisma.student.update({
          where: { id: stu.id },
          data: updateData,
        });

        if (pinUpdated) {
          await prisma.activityLog.deleteMany({
            where: {
              action: {
                contains: `PIN reset requested (${updated.studentId}`,
                mode: 'insensitive',
              },
            },
          });
        }

        await addActivityLog(
          updated.name,
          pinUpdated
            ? `Student PIN reset by ${req.auth!.name}`
            : `Student profile updated by ${req.auth!.name}`,
        );
        res.json({ student: toStudentDto(updated) });
      } catch (error) {
        console.error('Update student error:', error);
        res.status(500).json({ error: 'Unable to update student profile.' });
      }
    },
  );

  // Teacher-assisted student access (report: StudentAccessMethod.TEACHER_ASSISTED)
  app.post(
    '/api/staff/students/:id/assisted-session',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const id = String(req.params.id);
        if (!isValidUuid(id)) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        const stu = await prisma.student.findUnique({ where: { id } });
        if (!stu) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        if (req.auth!.role === 'Teacher') {
          const allowedClasses = new Set(await listTeacherClassIds(prisma, req.auth!.sub));
          if (!stu.classId || !allowedClasses.has(stu.classId)) {
            res.status(403).json({
              error: 'Teachers can only open assisted sessions for students in their assigned classes.',
            });
            return;
          }
        }

        const updated = await prisma.student.update({
          where: { id: stu.id },
          data: {
            accessMethod: 'TEACHER_ASSISTED',
            lastAccessedAt: new Date(),
          },
        });

        const token = signToken({
          sub: updated.id,
          role: 'Student',
          name: updated.name,
          accessMethod: 'TEACHER_ASSISTED',
          assistedBy: req.auth!.name,
          exp: Date.now() + 1000 * 60 * 60 * 4,
        });

        await addActivityLog(
          updated.name,
          `Teacher-assisted learning session opened by ${req.auth!.name}`,
        );
        res.json({
          token,
          accessMethod: 'TEACHER_ASSISTED' as StudentAccessMethod,
          assistedBy: req.auth!.name,
          student: toStudentDto(updated),
        });
      } catch (error) {
        console.error('Teacher-assisted session error:', error);
        res.status(500).json({ error: 'Unable to open teacher-assisted session.' });
      }
    },
  );

  // Teacher.setLearningGoals() — dedicated endpoint to update student learning level & individual goals
  app.put(
    '/api/staff/students/:id/learning-goals',
    requireAuth(['Administrator', 'Teacher']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const id = String(req.params.id);
        if (!isValidUuid(id)) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        const stu = await prisma.student.findUnique({ where: { id } });
        if (!stu) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        if (req.auth!.role === 'Teacher') {
          const allowedClasses = new Set(await listTeacherClassIds(prisma, req.auth!.sub));
          if (stu.classId && !allowedClasses.has(stu.classId)) {
            res.status(403).json({
              error: 'Teachers can only set learning goals for students in their assigned classes.',
            });
            return;
          }
        }

        const updateData: {
          learningLevel?: string;
          individualGoals?: string;
          dailyGoalWords?: number;
        } = {};
        if (req.body?.learningLevel !== undefined) {
          if (!VALID_LEARNING_LEVELS.includes(req.body.learningLevel)) {
            res.status(400).json({ error: 'Learning level must be BEGINNER, INTERMEDIATE, or ADVANCED.' });
            return;
          }
          updateData.learningLevel = req.body.learningLevel;
        }
        if (req.body?.individualGoals !== undefined) {
          if (typeof req.body.individualGoals !== 'string') {
            res.status(400).json({ error: 'Individual learning goals must be text.' });
            return;
          }
          updateData.individualGoals = req.body.individualGoals.trim().slice(0, 1000);
        }
        if (req.body?.dailyGoalWords !== undefined && req.body?.dailyGoalWords !== '') {
          const parsedGoal = Number(req.body.dailyGoalWords);
          if (!Number.isInteger(parsedGoal) || parsedGoal < 0 || parsedGoal > 100) {
            res.status(400).json({ error: 'Daily word goal must be a whole number between 0 and 100.' });
            return;
          }
          updateData.dailyGoalWords = parsedGoal;
        }

        const updated = await prisma.student.update({
          where: { id: stu.id },
          data: updateData,
        });
        await addActivityLog(
          updated.name,
          `Learning goals updated (${updated.learningLevel}) by ${req.auth!.name}`,
        );
        res.json({ student: toStudentDto(updated) });
      } catch (error) {
        console.error('Update learning goals error:', error);
        res.status(500).json({ error: 'Unable to update learning goals.' });
      }
    },
  );

  // Student-only: save personal email (students cannot change their own PIN)
  app.patch(
    '/api/student/settings',
    requireAuth(['Student']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const stu = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
        if (!stu) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        const updateData: {
          fullName?: string;
          age?: number | null;
          personalEmail?: string;
        } = {};
        if (typeof req.body?.fullName === 'string') {
          updateData.fullName = req.body.fullName.trim();
        }
        if (req.body?.age !== undefined) {
          if (req.body.age === null || req.body.age === '') {
            updateData.age = null;
          } else {
            const parsedAge = Number(req.body.age);
            if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
              res.status(400).json({ error: 'Age must be a whole number between 1 and 120.' });
              return;
            }
            updateData.age = parsedAge;
          }
        }
        if (typeof req.body?.personalEmail === 'string') {
          const nextEmail = req.body.personalEmail.trim().toLowerCase();
          if (nextEmail && !nextEmail.includes('@')) {
            res.status(400).json({ error: 'Please enter a valid email address.' });
            return;
          }
          updateData.personalEmail = nextEmail;
        }
        const updated = await prisma.student.update({
          where: { id: stu.id },
          data: updateData,
        });
        res.json({ student: toStudentDto(updated) });
      } catch (error) {
        console.error('Update student settings error:', error);
        res.status(500).json({ error: 'Unable to save settings.' });
      }
    },
  );

  app.delete(
    '/api/admin/students/:id',
    requireAuth(['Administrator']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const id = String(req.params.id);
        if (!isValidUuid(id)) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        const existing = await prisma.student.findUnique({ where: { id } });
        if (!existing) {
          res.status(404).json({ error: 'Student profile not found.' });
          return;
        }
        await prisma.student.delete({ where: { id } });
        await addActivityLog(existing.name, `Student profile removed by ${req.auth!.name}`);
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete student error:', error);
        res.status(500).json({ error: 'Unable to remove student profile.' });
      }
    },
  );

  // --- Student Portal Data ---
  app.get(
    '/api/student/dashboard',
    requireAuth(['Student']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = getPrisma();
        const stu = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
        if (!stu) {
          res.status(404).json({ error: 'Student not found.' });
          return;
        }
        const teacherIds = await listClassTeacherIds(prisma, stu.classId);
        const [cls, allActivities, attempts, attAgg, completions, planAssignments] = await Promise.all([
          stu.classId ? prisma.classroom.findUnique({ where: { id: stu.classId } }) : null,
          prisma.lessonActivity.findMany({
            where: {
              isPublished: true,
              approvedAt: { not: null },
              createdBy: { in: teacherIds },
            },
            orderBy: { createdAt: 'desc' },
            include: { targets: { orderBy: { orderIndex: 'asc' }, take: 1 } },
          }),
          prisma.practiceAttempt.findMany({
            where: { studentId: stu.id },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.practiceAttempt.aggregate({
            where: { studentId: stu.id },
            _sum: { starsEarned: true },
          }),
          prisma.rewardTransaction.count({ where: { studentId: stu.id } }),
          prisma.lessonAssignment.findMany({
            where: {
              OR: [{ studentId: stu.id }, ...(stu.classId ? [{ classId: stu.classId }] : [])],
              plan: { status: { not: 'DRAFT' } },
            },
            select: { plan: { select: { activityIds: true } } },
          }),
        ]);

        const attemptStars = attAgg._sum.starsEarned ?? 0;
        const nextStars = Math.max(stu.stars, attemptStars);
        const newBadges = badgesToUnlock({
          stars: nextStars,
          completions,
          owned: stu.badges,
        });
        const syncedStu =
          nextStars !== stu.stars || newBadges.length > 0
            ? await prisma.student.update({
                where: { id: stu.id },
                data: {
                  stars: nextStars,
                  badges: [...stu.badges, ...newBadges],
                },
              })
            : stu;

        const assignedActivityIds = new Set(planAssignments.flatMap((a) => a.plan.activityIds));
        const activities = allActivities.filter(
          (a) => assignedActivityIds.has(a.id) && isActivityForClass(a, stu.classId, teacherIds),
        );

        res.json({
          student: toStudentDto(syncedStu),
          className: cls ? cls.name : 'No class assigned',
          activities: activities.map(toActivityDto),
          attempts: attempts.map(toAttemptDto),
        });
      } catch (error) {
        console.error('Student dashboard error:', error);
        res.status(500).json({ error: 'Unable to load student dashboard.' });
      }
    },
  );

  // --- Pronunciation Assessment & Audio Recording Module ---
  app.use(
    '/api/assessments',
    createAssessmentRouter({
      getPrisma,
      requireAuth: (roles) => requireAuth(roles),
    }),
  );

  // --- Progress & Reports Module (Student Progress Dashboard) ---
  app.use(
    '/api',
    createProgressRouter({
      repo: createPrismaProgressRepository(getPrisma, getPgPool),
      requireAuth: (roles) => requireAuth(roles),
    }),
  );

  // --- Pronunciation Content & Learning Activity Engine ---
  app.use(
    '/api',
    createPronunciationRouter({
      repo: createPrismaPronunciationRepository(getPrisma),
      storage: pronunciationStorage,
      requireAuth: (roles) => requireAuth(roles),
      logActivity: addActivityLog,
    }),
  );

  // --- M3: Lesson Planning, Accessibility & Motivation ---
  const studentScope = createPrismaStudentScope(getPrisma);
  const m3Auth = (roles: UserRole[]) => requireAuth(roles);
  app.use(
    '/api',
    createAccessibilityRouter({
      repo: createPrismaAccessibilityRepository(getPrisma),
      scope: studentScope,
      requireAuth: m3Auth,
      logActivity: addActivityLog,
    }),
  );
  app.use(
    '/api',
    createLessonRouter({
      repo: createPrismaLessonRepository(getPrisma),
      catalog: createActivityCatalog(getPrisma),
      scope: studentScope,
      requireAuth: m3Auth,
      logActivity: addActivityLog,
    }),
  );
  app.use(
    '/api',
    createRewardsRouter({
      repo: createPrismaRewardRepository(getPrisma),
      scope: studentScope,
      requireAuth: m3Auth,
      logActivity: addActivityLog,
    }),
  );
  // --- Static Serving (Production) ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, '../../frontend/dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        service: 'SpeakSteps Backend API',
        status: 'running',
        databaseConfigured: isDatabaseConfigured(),
        frontendUrl: 'http://localhost:5173',
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeakSteps Backend API listening on http://localhost:${PORT}`);
    if (isDatabaseConfigured()) {
      const diag = getDatabaseDiagnostics();
      console.log(`Database configured (${diag.hostKind}, port ${diag.port})`);
    } else {
      console.log('Database waiting for DATABASE_URL in backend/.env (Supabase PostgreSQL)');
    }
  });
}

startServer();
