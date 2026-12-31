import type pg from 'pg';
import { isActivityForClass } from '../shared/classTeachers.ts';
import type { PrismaClient } from '../generated/prisma/client.ts';
import type { AudioSpeedPref, AvatarKey, TextSizePref, UserRole } from '../types.ts';
import type {
  RecommendedActivityRefDto,
  ReportClassOptionDto,
  ReportExistingPlanGoal,
  ReportReferenceMediaItem,
  ReportSupplementalData,
} from './reportTypes.ts';
import type {
  ActivityCompletionStatus,
  AssessmentStatus,
  AttemptSubmissionStatus,
  AuthorizedStudentListItem,
  DateRangeFilter,
  PhonemeAccuracyItem,
  RawActivityProgressRecord,
  RawAssignedActivity,
  RawAttemptRecord,
  RawClassRecord,
  RawRewardSummary,
  RawStudentRecord,
  RawTeacherRecord,
  WordAccuracyItem,
} from './types.ts';

export interface StudentProgressDataset {
  student: RawStudentRecord;
  classroom: RawClassRecord | null;
  teacher: RawTeacherRecord | null;
  assignedActivities: RawAssignedActivity[];
  progressRecords: RawActivityProgressRecord[];
  attempts: RawAttemptRecord[];
  rewards: RawRewardSummary;
}

export interface ProgressRepository {
  isRolePermittedForProgress(role: UserRole): Promise<boolean>;
  getTeacherAllowedClassIds(teacherUserId: string): Promise<Set<string>>;
  listAuthorizedStudents(caller: { userId: string; role: UserRole }): Promise<AuthorizedStudentListItem[]>;
  findStudentRecord(idOrCode: string): Promise<RawStudentRecord | null>;
  isTeacherAssignedToStudent(teacherUserId: string, student: RawStudentRecord): Promise<boolean>;
  loadStudentProgressDataset(
    student: RawStudentRecord,
    dateRange: DateRangeFilter,
  ): Promise<StudentProgressDataset>;
  loadReportSupplementalData?(caller: {
    userId: string;
    role: UserRole;
  }): Promise<ReportSupplementalData>;
}

const VALID_AVATARS: AvatarKey[] = ['amina', 'daniel', 'mei', 'farhan'];
const VALID_TEXT_SIZES: TextSizePref[] = ['Standard', 'Large (Recommended)', 'Extra Large'];
const VALID_AUDIO_SPEEDS: AudioSpeedPref[] = [
  'Slow & Clear (0.85x)',
  'Normal Pace (1.0x)',
  'Gentle Pitch + Slow',
];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_IDENT_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface SchemaMap {
  tables: Map<string, Set<string>>;
  fetchedAt: number;
}

function quoteIdent(ident: string): string {
  if (!SAFE_IDENT_REGEX.test(ident)) {
    throw new Error(`Unsafe SQL identifier rejected: ${ident}`);
  }
  return `"${ident}"`;
}

function pickCol(cols: Set<string>, candidates: string[]): string | null {
  for (const cand of candidates) {
    if (cols.has(cand)) return cand;
    // Case-insensitive match fallback
    for (const existing of cols) {
      if (existing.toLowerCase() === cand.toLowerCase()) {
        return existing;
      }
    }
  }
  return null;
}

function parsePhonemesText(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((p): p is string => typeof p === 'string')
      .map((p) => p.trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .trim()
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function parseNumberInRange(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

function parsePositiveSeconds(val: unknown, isMilliseconds = false): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  const secs = isMilliseconds ? num / 1000 : num;
  return secs > 0 ? secs : null;
}

function normalizeAssessmentStatus(rawStatus: unknown, hasValidScore: boolean): AssessmentStatus {
  if (typeof rawStatus === 'string' && rawStatus.trim()) {
    const s = rawStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (s === 'ASSESSED' || s === 'COMPLETED' || s === 'SUCCESS' || s === 'SUCCEEDED' || s === 'SCORED' || s === 'VALID') {
      return hasValidScore ? 'Assessed' : 'Inconclusive';
    }
    if (s === 'PENDING' || s === 'PENDING_ASSESSMENT' || s === 'QUEUED' || s === 'PROCESSING' || s === 'IN_PROGRESS') {
      return 'Pending Assessment';
    }
    if (s === 'INCONCLUSIVE' || s === 'NO_SPEECH' || s === 'UNINTELLIGIBLE' || s === 'LOW_CONFIDENCE' || s === 'UNUSABLE') {
      return 'Inconclusive';
    }
    if (s === 'FAILED' || s === 'ERROR' || s === 'REJECTED') {
      return 'Failed';
    }
    if (s === 'NOT_ASSESSED' || s === 'UNASSESSED' || s === 'NONE') {
      return 'Not Assessed';
    }
  }
  return hasValidScore ? 'Assessed' : 'Not Assessed';
}

function normalizeAttemptStatus(rawStatus: unknown): {
  attemptStatus: AttemptSubmissionStatus;
  isSynced: boolean;
} {
  if (typeof rawStatus === 'string' && rawStatus.trim()) {
    const s = rawStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (s === 'PENDING_SYNC' || s === 'LOCAL_ONLY' || s === 'UNSYNCED' || s === 'QUEUED_OFFLINE') {
      return { attemptStatus: 'Pending Sync', isSynced: false };
    }
    if (s === 'FAILED' || s === 'UPLOAD_FAILED' || s === 'ERROR') {
      return { attemptStatus: 'Failed', isSynced: true };
    }
    if (s === 'RECORDED' || s === 'UPLOADED') {
      return { attemptStatus: 'Recorded', isSynced: true };
    }
  }
  return { attemptStatus: 'Submitted', isSynced: true };
}

function normalizeCompletionStatus(rawStatus: unknown, completedAt: Date | null): ActivityCompletionStatus {
  if (completedAt) return 'Completed';
  if (typeof rawStatus === 'string' && rawStatus.trim()) {
    const s = rawStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (s === 'COMPLETED' || s === 'COMPLETE' || s === 'DONE' || s === 'FINISHED') {
      return 'Completed';
    }
    if (s === 'IN_PROGRESS' || s === 'STARTED' || s === 'ACTIVE' || s === 'PRACTISING') {
      return 'In Progress';
    }
  }
  return 'Not Started';
}

const DEMO_ASSESSMENT_PREFIX = 'DEMO_ASSESSMENT:';
const DEMO_PROGRESS_MARKER = '[DEMO_PROGRESS:';
const DEMO_LEVEL_REGEX = /\[Level:\s*([^\]]+)\]/i;

interface DemoAssessmentEnvelope {
  provider?: string;
  attemptStatus?: string;
  assessmentStatus?: string;
  accuracy?: number | null;
  durationSec?: number | null;
  audioUrl?: string | null;
  words?: unknown;
  phonemes?: unknown;
}

function parseDemoAssessmentEnvelope(clarityLabel: string): DemoAssessmentEnvelope | null {
  if (process.env.NODE_ENV === 'production') return null;
  if (!clarityLabel || !clarityLabel.startsWith(DEMO_ASSESSMENT_PREFIX)) return null;
  try {
    const raw = clarityLabel.slice(DEMO_ASSESSMENT_PREFIX.length);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as DemoAssessmentEnvelope) : null;
  } catch {
    return null;
  }
}

function parseDemoProgressAction(action: string): {
  studentId: string;
  activityId: string;
  status: string;
  progressPct?: number | null;
  completedTargetsCount?: number | null;
} | null {
  if (process.env.NODE_ENV === 'production') return null;
  const idx = action.indexOf(DEMO_PROGRESS_MARKER);
  if (idx === -1) return null;
  const jsonStart = idx + DEMO_PROGRESS_MARKER.length;
  const endIdx = action.lastIndexOf(']');
  if (endIdx <= jsonStart) return null;
  try {
    const parsed = JSON.parse(action.slice(jsonStart, endIdx));
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.studentId === 'string' &&
      typeof parsed.activityId === 'string' &&
      typeof parsed.status === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function parseWordAccuracyJson(raw: unknown): WordAccuracyItem[] | null {
  let parsed = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const items: WordAccuracyItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const word = typeof obj.word === 'string' ? obj.word : typeof obj.targetWord === 'string' ? obj.targetWord : typeof obj.text === 'string' ? obj.text : '';
    if (!word.trim()) continue;
    const acc = parseNumberInRange(
      obj.accuracy ?? obj.accuracyScore ?? obj.score ?? obj.pronunciationScore,
      0,
      100,
    );
    const status = typeof obj.status === 'string' ? obj.status : typeof obj.errorType === 'string' ? obj.errorType : undefined;
    items.push({ word: word.trim(), accuracy: acc, status });
  }
  return items.length > 0 ? items : null;
}

function parsePhonemeAccuracyJson(raw: unknown): PhonemeAccuracyItem[] | null {
  let parsed = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const items: PhonemeAccuracyItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const phoneme =
      typeof obj.phoneme === 'string'
        ? obj.phoneme
        : typeof obj.symbol === 'string'
          ? obj.symbol
          : typeof obj.sound === 'string'
            ? obj.sound
            : '';
    if (!phoneme.trim()) continue;
    const acc = parseNumberInRange(
      obj.accuracy ?? obj.accuracyScore ?? obj.score,
      0,
      100,
    );
    items.push({ phoneme: phoneme.trim(), accuracy: acc });
  }
  return items.length > 0 ? items : null;
}

export function createPrismaProgressRepository(
  getPrisma: () => PrismaClient,
  getPool: () => pg.Pool,
): ProgressRepository {
  let cachedSchema: SchemaMap | null = null;
  const SCHEMA_TTL_MS = 60_000;

  async function getSchemaMap(): Promise<Map<string, Set<string>>> {
    if (cachedSchema && Date.now() - cachedSchema.fetchedAt < SCHEMA_TTL_MS) {
      return cachedSchema.tables;
    }
    try {
      const pool = getPool();
      const res = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'`,
      );
      const tables = new Map<string, Set<string>>();
      for (const row of res.rows) {
        if (!SAFE_IDENT_REGEX.test(row.table_name) || !SAFE_IDENT_REGEX.test(row.column_name)) {
          continue;
        }
        let set = tables.get(row.table_name);
        if (!set) {
          set = new Set<string>();
          tables.set(row.table_name, set);
        }
        set.add(row.column_name);
      }
      cachedSchema = { tables, fetchedAt: Date.now() };
      return tables;
    } catch {
      return new Map();
    }
  }

  function toRawStudent(stu: {
    id: string;
    studentId: string;
    name: string;
    avatar: string;
    classId: string;
    stars: number;
    badges: string[];
    dailyGoalWords: number;
    wordsCompletedToday: number;
    teacherNotes: string;
    lastAccessedAt: Date;
    prefTextSize: string;
    prefAudioSpeed: string;
    prefSoundEnabled: boolean;
    prefHighContrast: boolean;
    prefReducedMotion: boolean;
    prefTextToSpeech?: boolean;
    prefAudioMode?: string;
    prefFontScale?: number;
    learningLevel?: string | null;
    individualGoals?: string | null;
  }, extra?: { learningLevel?: string | null; learningGoals?: string[] }): RawStudentRecord {
    const avatar: AvatarKey = VALID_AVATARS.includes(stu.avatar as AvatarKey)
      ? (stu.avatar as AvatarKey)
      : 'amina';
    const textSize: TextSizePref = VALID_TEXT_SIZES.includes(stu.prefTextSize as TextSizePref)
      ? (stu.prefTextSize as TextSizePref)
      : 'Large (Recommended)';
    const audioSpeed: AudioSpeedPref = VALID_AUDIO_SPEEDS.includes(stu.prefAudioSpeed as AudioSpeedPref)
      ? (stu.prefAudioSpeed as AudioSpeedPref)
      : 'Slow & Clear (0.85x)';

    const formatLevel = (raw: string | null | undefined): string | null => {
      if (!raw || !raw.trim()) return null;
      const upper = raw.trim().toUpperCase();
      if (upper === 'BEGINNER') return 'Beginner';
      if (upper === 'INTERMEDIATE') return 'Intermediate';
      if (upper === 'ADVANCED') return 'Advanced';
      return raw.trim();
    };

    let cleanNotes = stu.teacherNotes;
    let derivedLevel = formatLevel(stu.learningLevel) ?? formatLevel(extra?.learningLevel);
    if (process.env.NODE_ENV !== 'production' && cleanNotes) {
      const levelMatch = DEMO_LEVEL_REGEX.exec(cleanNotes);
      if (levelMatch && levelMatch[1]) {
        if (!derivedLevel) {
          derivedLevel = levelMatch[1].trim();
        }
        cleanNotes = cleanNotes.replace(DEMO_LEVEL_REGEX, '').trim();
      }
    }

    const directGoals =
      typeof stu.individualGoals === 'string' && stu.individualGoals.trim()
        ? stu.individualGoals
            .split(/[\r\n;]+/)
            .map((g) => g.trim())
            .filter(Boolean)
        : [];
    const mergedGoals = Array.from(new Set([...directGoals, ...(extra?.learningGoals ?? [])]));
    const preferredAudioMode =
      stu.prefAudioMode === 'REFERENCE_AUDIO' ||
      stu.prefAudioMode === 'TEXT_TO_SPEECH' ||
      stu.prefAudioMode === 'BOTH'
        ? stu.prefAudioMode
        : 'BOTH';
    const fontScale =
      typeof stu.prefFontScale === 'number' &&
      Number.isFinite(stu.prefFontScale) &&
      stu.prefFontScale >= 0.85 &&
      stu.prefFontScale <= 1.5
        ? stu.prefFontScale
        : textSize === 'Standard'
          ? 1.0
          : textSize === 'Extra Large'
            ? 1.28
            : 1.125;

    return {
      id: stu.id,
      studentId: stu.studentId,
      name: stu.name,
      avatar,
      classId: stu.classId,
      stars: stu.stars,
      badges: stu.badges,
      dailyGoalWords: stu.dailyGoalWords,
      wordsCompletedToday: stu.wordsCompletedToday,
      teacherNotes: cleanNotes,
      learningLevel: derivedLevel,
      learningGoals: mergedGoals,
      lastAccessedAt: stu.lastAccessedAt,
      preferences: {
        textSize,
        audioSpeed,
        soundEnabled: stu.prefSoundEnabled,
        highContrast: stu.prefHighContrast,
        reducedMotion: stu.prefReducedMotion,
        textToSpeechEnabled: stu.prefTextToSpeech ?? true,
        preferredAudioMode,
        fontScale,
      },
    };
  }

  async function loadOptionalStudentExtras(
    studentUuid: string,
    schema: Map<string, Set<string>>,
  ): Promise<{ learningLevel: string | null; learningGoals: string[] }> {
    let learningLevel: string | null = null;
    const learningGoals: string[] = [];

    const studentCols = schema.get('students');
    if (studentCols) {
      const levelCol = pickCol(studentCols, ['learningLevel', 'learning_level', 'proficiencyLevel', 'level']);
      const goalCol = pickCol(studentCols, ['individualGoals', 'learningGoal', 'learning_goal', 'learningGoals', 'learning_goals']);
      if (levelCol || goalCol) {
        try {
          const selectParts = [
            levelCol ? `${quoteIdent(levelCol)} AS lvl` : 'NULL AS lvl',
            goalCol ? `${quoteIdent(goalCol)} AS goals` : 'NULL AS goals',
          ];
          const res = await getPool().query(
            `SELECT ${selectParts.join(', ')} FROM "students" WHERE "userID" = $1 LIMIT 1`,
            [studentUuid],
          );
          const row = res.rows[0];
          if (row) {
            if (typeof row.lvl === 'string' && row.lvl.trim()) {
              learningLevel = row.lvl.trim();
            }
            if (Array.isArray(row.goals)) {
              for (const g of row.goals) {
                if (typeof g === 'string' && g.trim()) learningGoals.push(g.trim());
              }
            } else if (typeof row.goals === 'string' && row.goals.trim()) {
              for (const g of row.goals.split(/[\r\n;]+/)) {
                if (g.trim()) learningGoals.push(g.trim());
              }
            }
          }
        } catch {
          // Ignore optional column probe failure
        }
      }
    }

    // Check learning_plans table from Lesson Planning & Motivation module if present
    for (const planTable of ['learning_plans', 'student_learning_plans']) {
      const cols = schema.get(planTable);
      if (!cols) continue;
      const stuCol = pickCol(cols, ['studentId', 'student_id']);
      const goalCol = pickCol(cols, ['goal', 'goals', 'title', 'objective', 'description']);
      const levelCol = pickCol(cols, ['learningLevel', 'learning_level', 'difficultyLevel', 'level']);
      if (!stuCol || (!goalCol && !levelCol)) continue;
      try {
        const res = await getPool().query(
          `SELECT ${goalCol ? `${quoteIdent(goalCol)} AS goal` : 'NULL AS goal'},
                  ${levelCol ? `${quoteIdent(levelCol)} AS lvl` : 'NULL AS lvl'}
           FROM ${quoteIdent(planTable)}
           WHERE ${quoteIdent(stuCol)}::text = $1`,
          [studentUuid],
        );
        for (const r of res.rows) {
          if (!learningLevel && typeof r.lvl === 'string' && r.lvl.trim()) {
            learningLevel = r.lvl.trim();
          }
          if (typeof r.goal === 'string' && r.goal.trim()) {
            learningGoals.push(r.goal.trim());
          } else if (Array.isArray(r.goal)) {
            for (const item of r.goal) {
              if (typeof item === 'string' && item.trim()) learningGoals.push(item.trim());
            }
          }
        }
      } catch {
        // Ignore
      }
    }

    return {
      learningLevel,
      learningGoals: Array.from(new Set(learningGoals)),
    };
  }

  return {
    async isRolePermittedForProgress(role) {
      if (role !== 'Administrator' && role !== 'Teacher') return false;
      const prisma = getPrisma();
      const perms = await prisma.rolePermission.findMany({
        where: { id: { in: ['perm-3', 'perm-5'] } },
      });
      if (perms.length === 0) return true;
      const perm5 = perms.find((p) => p.id === 'perm-5');
      const perm3 = perms.find((p) => p.id === 'perm-3');
      if (role === 'Administrator') {
        const p5 = perm5 ? perm5.admin : true;
        const p3 = perm3 ? perm3.admin : true;
        return p5 || p3;
      }
      return perm5 ? perm5.teacher : true;
    },

    async getTeacherAllowedClassIds(teacherUserId) {
      const prisma = getPrisma();
      const [teacher, directClasses] = await Promise.all([
        prisma.staffUser.findUnique({ where: { id: teacherUserId } }),
        prisma.classroom.findMany({ where: { teacherId: teacherUserId } }),
      ]);
      const allowed = new Set<string>();
      for (const id of teacher?.assignedClassIds ?? []) {
        if (id) allowed.add(id);
      }
      for (const cls of directClasses) {
        if (cls.id) allowed.add(cls.id);
      }
      return allowed;
    },

    async listAuthorizedStudents(caller) {
      const prisma = getPrisma();
      const [allStudents, allClasses, allTeachers, schema] = await Promise.all([
        prisma.student.findMany({ orderBy: { studentId: 'asc' } }),
        prisma.classroom.findMany({ orderBy: { createdAt: 'asc' } }),
        prisma.staffUser.findMany({ where: { role: 'Teacher' } }),
        getSchemaMap(),
      ]);

      const classMap = new Map(allClasses.map((c) => [c.id, c]));
      const teacherById = new Map(allTeachers.map((t) => [t.id, t]));

      const resolveTeacherName = (classId: string): string | null => {
        if (!classId) return null;
        const cls = classMap.get(classId);
        if (cls?.teacherId && teacherById.has(cls.teacherId)) {
          return teacherById.get(cls.teacherId)!.name;
        }
        const assignedTeacher = allTeachers.find((t) => t.assignedClassIds.includes(classId));
        return assignedTeacher ? assignedTeacher.name : null;
      };

      let filteredStudents = allStudents;
      if (caller.role === 'Teacher') {
        const allowedClasses = await this.getTeacherAllowedClassIds(caller.userId);
        filteredStudents = allStudents.filter(
          (stu) => Boolean(stu.classId) && allowedClasses.has(stu.classId),
        );
      }

      // Check if lesson_activities exists to summarize difficulty level if student level isn't set
      const items: AuthorizedStudentListItem[] = [];
      for (const stu of filteredStudents) {
        const cls = stu.classId ? classMap.get(stu.classId) : undefined;
        const extras = await loadOptionalStudentExtras(stu.id, schema);
        const avatar: AvatarKey = VALID_AVATARS.includes(stu.avatar as AvatarKey)
          ? (stu.avatar as AvatarKey)
          : 'amina';

        let learningLevel = extras.learningLevel;
        if (!learningLevel && process.env.NODE_ENV !== 'production' && stu.teacherNotes) {
          const match = DEMO_LEVEL_REGEX.exec(stu.teacherNotes);
          if (match?.[1]) learningLevel = match[1].trim();
        }
        if (learningLevel) {
          const upper = learningLevel.trim().toUpperCase();
          if (upper === 'BEGINNER') learningLevel = 'Beginner';
          else if (upper === 'INTERMEDIATE') learningLevel = 'Intermediate';
          else if (upper === 'ADVANCED') learningLevel = 'Advanced';
        }

        items.push({
          id: stu.id,
          studentId: stu.studentId,
          name: stu.name,
          avatar,
          classId: stu.classId,
          className: cls ? cls.name : 'Unassigned',
          classCode: cls ? cls.classCode : '',
          teacherName: resolveTeacherName(stu.classId),
          learningLevel,
        });
      }
      return items;
    },

    async findStudentRecord(idOrCode) {
      const trimmed = idOrCode.trim();
      if (!trimmed) return null;
      const prisma = getPrisma();

      let stu = null;
      if (UUID_REGEX.test(trimmed)) {
        stu = await prisma.student.findUnique({ where: { id: trimmed } });
      }
      if (!stu) {
        stu = await prisma.student.findFirst({
          where: {
            studentId: {
              equals: trimmed,
              mode: 'insensitive',
            },
          },
        });
      }
      if (!stu) return null;

      const schema = await getSchemaMap();
      const extras = await loadOptionalStudentExtras(stu.id, schema);
      return toRawStudent(stu, extras);
    },

    async isTeacherAssignedToStudent(teacherUserId, student) {
      if (!student.classId) return false;
      const allowedClasses = await this.getTeacherAllowedClassIds(teacherUserId);
      return allowedClasses.has(student.classId);
    },

    async loadStudentProgressDataset(student, dateRange) {
      const prisma = getPrisma();
      const schema = await getSchemaMap();
      const pool = getPool();

      const [classroomRow, allTeachers, legacyAttempts] = await Promise.all([
        student.classId
          ? prisma.classroom.findUnique({ where: { id: student.classId } })
          : Promise.resolve(null),
        prisma.staffUser.findMany({ where: { role: 'Teacher' } }),
        prisma.practiceAttempt.findMany({
          where: { studentId: student.id },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const classroom: RawClassRecord | null = classroomRow
        ? {
            id: classroomRow.id,
            classCode: classroomRow.classCode,
            name: classroomRow.name,
            teacherId: classroomRow.teacherId,
          }
        : null;

      let teacher: RawTeacherRecord | null = null;
      if (classroom) {
        const matched =
          (classroom.teacherId
            ? allTeachers.find((t) => t.id === classroom.teacherId)
            : undefined) ??
          allTeachers.find((t) => t.assignedClassIds.includes(classroom.id));
        if (matched) {
          teacher = {
            id: matched.id,
            name: matched.name,
            email: matched.email,
            assignedClassIds: matched.assignedClassIds,
          };
        }
      }

      // 1. Gather Assigned Activities from lesson_activities & pronunciation_targets (single source of truth)
      const assignedActivitiesMap = new Map<string, RawAssignedActivity>();

      // Explicit student/class assignment IDs from M3 lesson_plans + lesson_assignments (published plans only)
      const explicitlyAssignedIds = new Set<string>();
      const hasLessonPlanTables = schema.has('lesson_plans') && schema.has('lesson_assignments');
      if (hasLessonPlanTables) {
        try {
          const lpCols = schema.get('lesson_plans')!;
          const statusCol = pickCol(lpCols, ['status']);
          const conditions: string[] = [`la."studentId"::text = $1`];
          const values: unknown[] = [student.id];
          if (student.classId) {
            values.push(student.classId);
            conditions.push(`la."classId"::text = $${values.length}`);
          }
          const statusClause = statusCol ? `AND COALESCE(lp.${quoteIdent(statusCol)}, 'PUBLISHED') <> 'DRAFT'` : '';
          const res = await pool.query<{ activityIds: string[] | null }>(
            `SELECT lp."activityIds"
             FROM "lesson_assignments" la
             INNER JOIN "lesson_plans" lp ON lp."id" = la."planId"
             WHERE (${conditions.join(' OR ')}) ${statusClause}`,
            values,
          );
          for (const row of res.rows) {
            if (Array.isArray(row.activityIds)) {
              for (const actId of row.activityIds) {
                if (typeof actId === 'string' && actId) explicitlyAssignedIds.add(actId);
              }
            }
          }
        } catch {
          // Ignore optional lesson plan join error
        }
      }

      // Check Module 2: lesson_activities & pronunciation_targets (published & admin-approved only)
      if (schema.has('lesson_activities')) {
        try {
          const laCols = schema.get('lesson_activities')!;
          const approvedAtCol = pickCol(laCols, ['approvedAt', 'approved_at']);
          const approvalClause = approvedAtCol ? `AND ${quoteIdent(approvedAtCol)} IS NOT NULL` : '';
          const laRes = await pool.query<{
            id: string;
            title: string;
            activityType: string;
            difficultyLevel: string;
            isPublished: boolean;
            classIds: string[];
            createdBy: string;
            createdAt: Date;
          }>(
            `SELECT "id"::text AS id, "title", "activityType", "difficultyLevel", "isPublished", "classIds", "createdBy"::text AS "createdBy", "createdAt"
             FROM "lesson_activities"
             WHERE "isPublished" = true ${approvalClause}
             ORDER BY "createdAt" DESC`,
          );

          // Same rule as the student portal: only activities by teachers of the student's class.
          const classTeacherIds = student.classId
            ? allTeachers
                .filter(
                  (t) =>
                    t.id === classroomRow?.teacherId || t.assignedClassIds.includes(student.classId),
                )
                .map((t) => t.id)
            : [];
          const matchingLessons = laRes.rows.filter((la) => {
            const classIds = Array.isArray(la.classIds) ? la.classIds : [];
            const inClass = isActivityForClass(
              { createdBy: la.createdBy, classIds },
              student.classId,
              classTeacherIds,
            );
            return hasLessonPlanTables ? explicitlyAssignedIds.has(la.id) && inClass : inClass;
          });

          const targetMap = new Map<string, Array<{ word: string; phonemes: string[] }>>();
          if (matchingLessons.length > 0 && schema.has('pronunciation_targets')) {
            const ids = matchingLessons.map((m) => m.id);
            const tRes = await pool.query<{
              lessonActivityId: string;
              targetText: string;
              phonemes: string[];
            }>(
              `SELECT "lessonActivityId"::text AS "lessonActivityId", "targetText", "phonemes"
               FROM "pronunciation_targets"
               WHERE "lessonActivityId"::text = ANY($1::text[])
               ORDER BY "orderIndex" ASC`,
              [ids],
            );
            for (const t of tRes.rows) {
              const list = targetMap.get(t.lessonActivityId) ?? [];
              list.push({
                word: t.targetText,
                phonemes: parsePhonemesText(t.phonemes),
              });
              targetMap.set(t.lessonActivityId, list);
            }
          }

          for (const la of matchingLessons) {
            assignedActivitiesMap.set(la.id, {
              id: la.id,
              title: la.title,
              category: la.activityType || 'Lesson',
              activityType: la.activityType || 'WORD',
              difficultyLevel: la.difficultyLevel || null,
              targetWords: targetMap.get(la.id) ?? [],
              createdAt: new Date(la.createdAt),
            });
          }
        } catch {
          // Ignore if schema differs
        }
      }

      // 2. Gather Actual Activity Completion / Progress Records (Module 4)
      const progressRecords: RawActivityProgressRecord[] = [];
      for (const progTable of [
        'activity_progress',
        'student_activity_progress',
        'lesson_progress',
        'student_lesson_progress',
        'lesson_assignments',
        'activity_assignments',
      ]) {
        const cols = schema.get(progTable);
        if (!cols) continue;
        const stuCol = pickCol(cols, ['studentId', 'student_id']);
        const actCol = pickCol(cols, ['activityId', 'activity_id', 'lessonActivityId', 'lesson_activity_id']);
        const statusCol = pickCol(cols, ['status', 'completionStatus', 'completion_status', 'progressStatus']);
        const completedAtCol = pickCol(cols, ['completedAt', 'completed_at']);
        const pctCol = pickCol(cols, ['progressPct', 'progress_pct', 'completionPercentage', 'progress']);
        const completedTargetsCol = pickCol(cols, ['completedTargetsCount', 'completed_targets_count', 'completedTargets']);
        const updatedCol = pickCol(cols, ['updatedAt', 'updated_at']);

        if (!stuCol || !actCol || (!statusCol && !completedAtCol)) continue;

        try {
          const res = await pool.query(
            `SELECT ${quoteIdent(actCol)}::text AS act_id,
                    ${statusCol ? `${quoteIdent(statusCol)}::text` : 'NULL'} AS status_val,
                    ${completedAtCol ? quoteIdent(completedAtCol) : 'NULL'} AS completed_at,
                    ${pctCol ? quoteIdent(pctCol) : 'NULL'} AS pct_val,
                    ${completedTargetsCol ? quoteIdent(completedTargetsCol) : 'NULL'} AS targets_done,
                    ${updatedCol ? quoteIdent(updatedCol) : 'NULL'} AS updated_at
             FROM ${quoteIdent(progTable)}
             WHERE ${quoteIdent(stuCol)}::text = $1`,
            [student.id],
          );

          for (const r of res.rows) {
            if (typeof r.act_id !== 'string' || !r.act_id) continue;
            const completedAt = r.completed_at ? new Date(r.completed_at) : null;
            const status = normalizeCompletionStatus(r.status_val, completedAt);
            progressRecords.push({
              activityId: r.act_id,
              status,
              completedTargetsCount:
                r.targets_done !== null && r.targets_done !== undefined
                  ? Number(r.targets_done)
                  : null,
              progressPct: parseNumberInRange(r.pct_val, 0, 100),
              completedAt,
              updatedAt: r.updated_at ? new Date(r.updated_at) : null,
            });
          }
        } catch {
          // Ignore optional progress table read errors
        }
      }

      // Dev-only fallback: read explicitly tagged [DEMO_PROGRESS:...] completion fixtures from activity_logs
      // when no dedicated activity_progress table is present in the schema yet.
      if (progressRecords.length === 0 && process.env.NODE_ENV !== 'production') {
        const demoLogs = await prisma.activityLog.findMany({
          where: {
            id: { startsWith: 'demo-prog-' },
            action: { contains: student.id },
          },
        });
        for (const log of demoLogs) {
          const parsed = parseDemoProgressAction(log.action);
          if (!parsed || parsed.studentId !== student.id) continue;
          const isDone = parsed.status.toLowerCase() === 'completed';
          const status = normalizeCompletionStatus(
            parsed.status,
            isDone ? log.createdAt : null,
          );
          progressRecords.push({
            activityId: parsed.activityId,
            status,
            completedTargetsCount:
              typeof parsed.completedTargetsCount === 'number'
                ? parsed.completedTargetsCount
                : null,
            progressPct: parseNumberInRange(parsed.progressPct, 0, 100),
            completedAt: isDone ? log.createdAt : null,
            updatedAt: log.createdAt,
          });
        }
      }

      // 3. Gather Practice Attempts & AI Pronunciation Assessments
      // Inspect optional AI assessment columns on practice_attempts if extended by Module 3
      const paCols = schema.get('practice_attempts') ?? new Set<string>();
      const extraAttemptFields = new Map<string, Record<string, unknown>>();

      const optionalPaCols = [
        'accuracyScore',
        'accuracy_score',
        'pronunciationAccuracy',
        'overallAccuracy',
        'assessmentStatus',
        'assessment_status',
        'attemptStatus',
        'attempt_status',
        'audioUrl',
        'audio_url',
        'recordingUrl',
        'recording_url',
        'durationSeconds',
        'duration_seconds',
        'durationMs',
        'duration_ms',
        'wordScores',
        'word_scores',
        'wordLevelAccuracy',
        'phonemeScores',
        'phoneme_scores',
        'phonemeLevelAccuracy',
        'aiProvider',
        'ai_provider',
        'provider',
        'phonemes',
        'targetPhonemes',
      ].filter((c) => paCols.has(c));

      if (optionalPaCols.length > 0 && legacyAttempts.length > 0) {
        try {
          const selectList = ['"id"::text AS id', ...optionalPaCols.map((c) => quoteIdent(c))];
          const res = await pool.query(
            `SELECT ${selectList.join(', ')} FROM "practice_attempts" WHERE "studentId"::text = $1`,
            [student.id],
          );
          for (const row of res.rows) {
            if (typeof row.id === 'string') {
              extraAttemptFields.set(row.id, row);
            }
          }
        } catch {
          // Ignore
        }
      }

      // Also inspect dedicated assessment / audio attempt tables if Module 3 stores them separately
      const assessmentByAttemptId = new Map<string, Record<string, unknown>>();
      const standaloneAttempts: RawAttemptRecord[] = [];

      for (const assessTable of [
        'pronunciation_assessments',
        'assessments',
        'pronunciation_attempts',
        'recording_attempts',
        'speech_assessments',
      ]) {
        const cols = schema.get(assessTable);
        if (!cols) continue;

        const idCol = pickCol(cols, ['id']);
        const stuCol = pickCol(cols, ['studentId', 'student_id']);
        const attemptLinkCol = pickCol(cols, ['attemptId', 'attempt_id', 'practiceAttemptId', 'practice_attempt_id']);
        const actCol = pickCol(cols, ['activityId', 'activity_id', 'lessonActivityId', 'lesson_activity_id']);
        const wordCol = pickCol(cols, ['targetWord', 'target_word', 'targetText', 'target_text', 'word']);
        const accCol = pickCol(cols, ['accuracyScore', 'accuracy_score', 'overallAccuracy', 'overall_accuracy', 'pronunciationAccuracy', 'score']);
        const statusCol = pickCol(cols, ['assessmentStatus', 'assessment_status', 'status']);
        const attStatusCol = pickCol(cols, ['attemptStatus', 'attempt_status', 'submissionStatus']);
        const feedbackCol = pickCol(cols, ['feedback', 'feedbackMessage', 'feedback_message', 'aiFeedback']);
        const audioCol = pickCol(cols, ['audioUrl', 'audio_url', 'recordingUrl', 'recording_url']);
        const durSecCol = pickCol(cols, ['durationSeconds', 'duration_seconds', 'duration']);
        const durMsCol = pickCol(cols, ['durationMs', 'duration_ms']);
        const wordAccCol = pickCol(cols, ['wordLevelAccuracy', 'word_level_accuracy', 'wordScores', 'word_scores']);
        const phonemeAccCol = pickCol(cols, ['phonemeLevelAccuracy', 'phoneme_level_accuracy', 'phonemeScores', 'phoneme_scores']);
        const providerCol = pickCol(cols, ['aiProvider', 'ai_provider', 'provider']);
        const starsCol = pickCol(cols, ['starsEarned', 'stars_earned', 'stars']);
        const createdCol = pickCol(cols, ['assessedAt', 'assessed_at', 'recordedAt', 'createdAt', 'created_at']);

        if (!idCol || !stuCol) continue;

        try {
          const selectCols = [
            `${quoteIdent(idCol)}::text AS rec_id`,
            attemptLinkCol ? `${quoteIdent(attemptLinkCol)}::text AS linked_attempt_id` : 'NULL AS linked_attempt_id',
            actCol ? `${quoteIdent(actCol)}::text AS act_id` : 'NULL AS act_id',
            wordCol ? `${quoteIdent(wordCol)}::text AS word_val` : 'NULL AS word_val',
            accCol ? `${quoteIdent(accCol)} AS acc_val` : 'NULL AS acc_val',
            statusCol ? `${quoteIdent(statusCol)}::text AS status_val` : 'NULL AS status_val',
            attStatusCol ? `${quoteIdent(attStatusCol)}::text AS att_status_val` : 'NULL AS att_status_val',
            feedbackCol ? `${quoteIdent(feedbackCol)}::text AS feedback_val` : 'NULL AS feedback_val',
            audioCol ? `${quoteIdent(audioCol)}::text AS audio_val` : 'NULL AS audio_val',
            durSecCol ? `${quoteIdent(durSecCol)} AS dur_sec` : 'NULL AS dur_sec',
            durMsCol ? `${quoteIdent(durMsCol)} AS dur_ms` : 'NULL AS dur_ms',
            wordAccCol ? `${quoteIdent(wordAccCol)} AS word_acc` : 'NULL AS word_acc',
            phonemeAccCol ? `${quoteIdent(phonemeAccCol)} AS phoneme_acc` : 'NULL AS phoneme_acc',
            providerCol ? `${quoteIdent(providerCol)}::text AS provider_val` : 'NULL AS provider_val',
            starsCol ? `${quoteIdent(starsCol)} AS stars_val` : 'NULL AS stars_val',
            createdCol ? `${quoteIdent(createdCol)} AS created_val` : 'CURRENT_TIMESTAMP AS created_val',
          ];

          const res = await pool.query(
            `SELECT ${selectCols.join(', ')}
             FROM ${quoteIdent(assessTable)}
             WHERE ${quoteIdent(stuCol)}::text = $1`,
            [student.id],
          );

          for (const r of res.rows) {
            if (typeof r.linked_attempt_id === 'string' && r.linked_attempt_id) {
              assessmentByAttemptId.set(r.linked_attempt_id, r);
            } else if (typeof r.rec_id === 'string') {
              const rawScore = parseNumberInRange(r.acc_val, 0, 100);
              const assessmentStatus = normalizeAssessmentStatus(r.status_val ?? (rawScore !== null ? 'ASSESSED' : null), rawScore !== null);
              const { attemptStatus, isSynced } = normalizeAttemptStatus(r.att_status_val);
              const actId = typeof r.act_id === 'string' ? r.act_id : '';
              const assignedAct = assignedActivitiesMap.get(actId);
              const targetWord =
                (typeof r.word_val === 'string' && r.word_val.trim()) ||
                assignedAct?.targetWords[0]?.word ||
                'Pronunciation Target';

              standaloneAttempts.push({
                id: r.rec_id,
                studentId: student.id,
                activityId: actId,
                activityName: assignedAct?.title ?? null,
                targetWord,
                targetPhonemes: assignedAct?.targetWords.find(
                  (tw) => tw.word.toLowerCase() === targetWord.toLowerCase(),
                )?.phonemes ?? [],
                attemptedAt: r.created_val ? new Date(r.created_val) : new Date(),
                attemptStatus,
                assessmentStatus,
                accuracyScore: assessmentStatus === 'Assessed' ? rawScore : null,
                wordLevelAccuracy: parseWordAccuracyJson(r.word_acc),
                phonemeLevelAccuracy: parsePhonemeAccuracyJson(r.phoneme_acc),
                feedback: typeof r.feedback_val === 'string' && r.feedback_val.trim() ? r.feedback_val.trim() : null,
                encouragementTip: null,
                aiProvider: typeof r.provider_val === 'string' && r.provider_val.trim() ? r.provider_val.trim() : null,
                audioUrl: typeof r.audio_val === 'string' && r.audio_val.trim() ? r.audio_val.trim() : null,
                durationSeconds:
                  parsePositiveSeconds(r.dur_sec, false) ?? parsePositiveSeconds(r.dur_ms, true),
                starsEarned: Number.isFinite(Number(r.stars_val)) ? Math.max(0, Number(r.stars_val)) : 0,
                isSynced,
              });
            }
          }
        } catch {
          // Ignore optional assessment table errors
        }
      }

      // Build unified RawAttemptRecord list from practice_attempts (+ linked assessments) and standalone assessment attempts
      const attempts: RawAttemptRecord[] = [];

      for (const pa of legacyAttempts) {
        const extra = extraAttemptFields.get(pa.id) ?? {};
        const linked = assessmentByAttemptId.get(pa.id) ?? {};
        const demoEnv = parseDemoAssessmentEnvelope(pa.clarityLabel);

        const rawScore = parseNumberInRange(
          linked.acc_val ??
            extra.accuracyScore ??
            extra.accuracy_score ??
            extra.pronunciationAccuracy ??
            extra.overallAccuracy ??
            demoEnv?.accuracy,
          0,
          100,
        );

        const rawStatusVal =
          linked.status_val ??
          extra.assessmentStatus ??
          extra.assessment_status ??
          demoEnv?.assessmentStatus ??
          null;

        // IMPORTANT Rule 3.5: Legacy typed-text practice_attempts have NO AI assessment status or score.
        // They remain 'Not Assessed' with accuracyScore = null unless actual AI assessment data (or a dev-only DEMO_ASSESSMENT fixture) exists.
        const assessmentStatus =
          rawStatusVal !== null || rawScore !== null
            ? normalizeAssessmentStatus(rawStatusVal ?? 'ASSESSED', rawScore !== null)
            : 'Not Assessed';

        const { attemptStatus, isSynced } = normalizeAttemptStatus(
          linked.att_status_val ??
            extra.attemptStatus ??
            extra.attempt_status ??
            demoEnv?.attemptStatus,
        );

        const assignedAct = assignedActivitiesMap.get(pa.activityId);
        const activityName = assignedAct?.title ?? null;

        const targetPhonemes =
          parsePhonemesText(extra.targetPhonemes ?? extra.phonemes) ||
          [];
        const fallbackPhonemes =
          targetPhonemes.length > 0
            ? targetPhonemes
            : assignedAct?.targetWords.find(
                (tw) => tw.word.toLowerCase() === pa.word.toLowerCase(),
              )?.phonemes ?? [];

        const audioVal =
          linked.audio_val ??
          extra.audioUrl ??
          extra.audio_url ??
          extra.recordingUrl ??
          extra.recording_url ??
          demoEnv?.audioUrl;

        const providerVal =
          linked.provider_val ??
          extra.aiProvider ??
          extra.ai_provider ??
          extra.provider ??
          demoEnv?.provider;

        const durationSeconds =
          parsePositiveSeconds(
            linked.dur_sec ??
              extra.durationSeconds ??
              extra.duration_seconds ??
              demoEnv?.durationSec,
            false,
          ) ??
          parsePositiveSeconds(linked.dur_ms ?? extra.durationMs ?? extra.duration_ms, true);

        const feedbackText =
          (typeof linked.feedback_val === 'string' && linked.feedback_val.trim()) ||
          (pa.feedbackMessage && pa.feedbackMessage.trim()) ||
          null;

        attempts.push({
          id: pa.id,
          studentId: pa.studentId,
          activityId: pa.activityId,
          activityName,
          targetWord: pa.word,
          targetPhonemes: fallbackPhonemes,
          attemptedAt: pa.createdAt,
          attemptStatus,
          assessmentStatus,
          accuracyScore: assessmentStatus === 'Assessed' ? rawScore : null,
          wordLevelAccuracy: parseWordAccuracyJson(
            linked.word_acc ??
              extra.wordLevelAccuracy ??
              extra.wordScores ??
              extra.word_scores ??
              demoEnv?.words,
          ),
          phonemeLevelAccuracy: parsePhonemeAccuracyJson(
            linked.phoneme_acc ??
              extra.phonemeLevelAccuracy ??
              extra.phonemeScores ??
              extra.phoneme_scores ??
              demoEnv?.phonemes,
          ),
          feedback: feedbackText,
          encouragementTip: pa.encouragementTip?.trim() || null,
          aiProvider: typeof providerVal === 'string' && providerVal.trim() ? providerVal.trim() : null,
          audioUrl: typeof audioVal === 'string' && audioVal.trim() ? audioVal.trim() : null,
          durationSeconds,
          starsEarned: pa.starsEarned,
          isSynced,
        });
      }

      const existingIds = new Set(attempts.map((a) => a.id));
      for (const sa of standaloneAttempts) {
        if (!existingIds.has(sa.id)) {
          attempts.push(sa);
        }
      }

      // 4. Gather Rewards from M3 reward_transactions (populate explicitTransactions & sum in range)
      let transactionsInRangeStars: number | null = null;
      let transactionsCount: number | null = null;
      const explicitTransactions: Array<{
        id: string;
        label: string;
        starsEarned: number;
        awardedAt: Date;
      }> = [];

      const rewardCols = schema.get('reward_transactions');
      if (rewardCols) {
        const stuCol = pickCol(rewardCols, ['studentId', 'student_id']);
        const starsCol = pickCol(rewardCols, ['points', 'stars']);
        const createdCol = pickCol(rewardCols, ['createdAt', 'created_at', 'awardedAt']);
        const titleCol = pickCol(rewardCols, ['activityTitle', 'activity_title']);
        const reasonCol = pickCol(rewardCols, ['reason']);
        if (stuCol && starsCol) {
          try {
            const params: unknown[] = [student.id];
            const whereParts = [`${quoteIdent(stuCol)}::text = $1`];
            if (createdCol && dateRange.startDate) {
              params.push(dateRange.startDate.toISOString());
              whereParts.push(`${quoteIdent(createdCol)} >= $${params.length}::timestamptz`);
            }
            if (createdCol && dateRange.endDate) {
              params.push(dateRange.endDate.toISOString());
              whereParts.push(`${quoteIdent(createdCol)} <= $${params.length}::timestamptz`);
            }
            const res = await pool.query<{
              id: string;
              pts: number;
              title: string | null;
              reason: string | null;
              awarded_at: Date;
            }>(
              `SELECT "id"::text AS id,
                      ${quoteIdent(starsCol)} AS pts,
                      ${titleCol ? `${quoteIdent(titleCol)}::text` : 'NULL'} AS title,
                      ${reasonCol ? `${quoteIdent(reasonCol)}::text` : 'NULL'} AS reason,
                      ${createdCol ? quoteIdent(createdCol) : 'NOW()'} AS awarded_at
               FROM "reward_transactions"
               WHERE ${whereParts.join(' AND ')}
               ORDER BY ${createdCol ? quoteIdent(createdCol) : '"id"'} DESC`,
              params,
            );
            if (res.rows.length > 0) {
              let sum = 0;
              for (const row of res.rows) {
                const pts = Math.max(0, Number(row.pts ?? 0));
                sum += pts;
                const title = typeof row.title === 'string' && row.title.trim() ? row.title.trim() : '';
                const reason =
                  typeof row.reason === 'string' && row.reason.trim()
                    ? row.reason.trim()
                    : 'Completed pronunciation practice';
                explicitTransactions.push({
                  id: row.id,
                  label: title ? `${reason}: "${title}"` : reason,
                  starsEarned: pts,
                  awardedAt: new Date(row.awarded_at),
                });
              }
              transactionsInRangeStars = sum;
              transactionsCount = res.rows.length;
            }
          } catch {
            // Ignore optional reward table query failure
          }
        }
      }

      return {
        student,
        classroom,
        teacher,
        assignedActivities: Array.from(assignedActivitiesMap.values()),
        progressRecords,
        attempts,
        rewards: {
          totalStars: student.stars,
          badges: student.badges,
          transactionsInRangeStars,
          transactionsCount,
          ...(explicitTransactions.length > 0 ? { explicitTransactions } : {}),
        },
      };
    },

    async loadReportSupplementalData(caller) {
      const prisma = getPrisma();
      const pool = getPool();
      const schema = await getSchemaMap();

      const [allClasses, allStudents, allTeachers] = await Promise.all([
        prisma.classroom.findMany({ orderBy: { createdAt: 'asc' } }),
        prisma.student.findMany({ orderBy: { studentId: 'asc' } }),
        prisma.staffUser.findMany({ where: { role: 'Teacher' } }),
      ]);

      const allowedClassIds =
        caller.role === 'Teacher'
          ? await this.getTeacherAllowedClassIds(caller.userId)
          : null;

      const teacherById = new Map(allTeachers.map((t) => [t.id, t]));
      const resolveTeacherName = (cls: { id: string; teacherId: string }): string | null => {
        if (cls.teacherId && teacherById.has(cls.teacherId)) {
          return teacherById.get(cls.teacherId)!.name;
        }
        const assigned = allTeachers.find((t) => t.assignedClassIds.includes(cls.id));
        return assigned ? assigned.name : null;
      };

      const studentCountByClass = new Map<string, number>();
      for (const stu of allStudents) {
        if (!stu.classId) continue;
        studentCountByClass.set(stu.classId, (studentCountByClass.get(stu.classId) ?? 0) + 1);
      }

      const authorizedClasses: ReportClassOptionDto[] = allClasses
        .filter((cls) => (allowedClassIds ? allowedClassIds.has(cls.id) : true))
        .map((cls) => ({
          classId: cls.id,
          classCode: cls.classCode,
          name: cls.name,
          teacherName: resolveTeacherName(cls),
          studentCount: studentCountByClass.get(cls.id) ?? 0,
        }));

      const availableActivities: RecommendedActivityRefDto[] = [];
      const referenceMediaByWord: Record<string, ReportReferenceMediaItem> = {};

      const lessonActivitiesAvailable = schema.has('lesson_activities');
      const lessonPlansAvailable =
        schema.has('lesson_plans') && schema.has('lesson_assignments');

      // Guarded M2 LessonActivity + PronunciationTarget read (Refinement #3)
      if (lessonActivitiesAvailable) {
        try {
          const laCols = schema.get('lesson_activities')!;
          const createdByCol = pickCol(laCols, ['createdBy', 'created_by']);
          const activityTypeCol = pickCol(laCols, ['activityType', 'activity_type']);
          const isPublishedCol = pickCol(laCols, ['isPublished', 'is_published']);

          const laRes = await pool.query<{
            id: string;
            title: string;
            act_type: string | null;
            is_pub: boolean | null;
            created_by: string | null;
          }>(
            `SELECT "id"::text AS id,
                    "title",
                    ${activityTypeCol ? `${quoteIdent(activityTypeCol)}::text` : `'WORD'`} AS act_type,
                    ${isPublishedCol ? quoteIdent(isPublishedCol) : 'true'} AS is_pub,
                    ${createdByCol ? `${quoteIdent(createdByCol)}::text` : 'NULL'} AS created_by
             FROM "lesson_activities"
             ORDER BY "createdAt" DESC`,
          );

          const visibleLessons = laRes.rows.filter(
            (r) => r.created_by === caller.userId || caller.role === 'Administrator',
          );

          const targetsByLesson = new Map<
            string,
            Array<{ word: string; phonemes: string[] }>
          >();

          if (visibleLessons.length > 0 && schema.has('pronunciation_targets')) {
            const ids = visibleLessons.map((l) => l.id);
            const ptRes = await pool.query<{
              lesson_id: string;
              target_text: string;
              phonemes: unknown;
            }>(
              `SELECT "lessonActivityId"::text AS lesson_id,
                      "targetText" AS target_text,
                      "phonemes"
               FROM "pronunciation_targets"
               WHERE "lessonActivityId"::text = ANY($1::text[])
               ORDER BY "orderIndex" ASC`,
              [ids],
            );

            for (const row of ptRes.rows) {
              const word = (row.target_text ?? '').trim();
              if (!word) continue;
              const phonemes = parsePhonemesText(row.phonemes);
              const list = targetsByLesson.get(row.lesson_id) ?? [];
              list.push({ word, phonemes });
              targetsByLesson.set(row.lesson_id, list);
            }
          }

          for (const la of visibleLessons) {
            const targets = targetsByLesson.get(la.id) ?? [];
            const actType = (la.act_type ?? 'WORD').toUpperCase();
            availableActivities.push({
              id: la.id,
              title: la.title,
              source: 'lesson_activity',
              activityType: actType,
              category: actType,
              targetWords: targets.map((t) => t.word),
              targetPhonemes: Array.from(new Set(targets.flatMap((t) => t.phonemes))),
            });

            for (const t of targets) {
              const key = t.word.toLowerCase().replace(/\s+/g, ' ');
              if (!referenceMediaByWord[key]) {
                referenceMediaByWord[key] = {
                  targetWord: t.word,
                  phonemes: t.phonemes,
                  referenceAudioUrl: null,
                  activityType: actType,
                };
              }
            }
          }
        } catch {
          // Gracefully degrade if M2 tables are missing or differ in live database
        }
      }

      // Guarded M3 LessonPlan + LessonAssignment read (Refinement #3)
      const existingPlanGoals: ReportExistingPlanGoal[] = [];
      if (schema.has('lesson_plans')) {
        try {
          const lpCols = schema.get('lesson_plans')!;
          const createdByCol = pickCol(lpCols, ['createdBy', 'created_by']);
          const goalsCol = pickCol(lpCols, ['goals', 'goal']);
          const activityIdsCol = pickCol(lpCols, ['activityIds', 'activity_ids']);
          const statusCol = pickCol(lpCols, ['status']);

          const params: unknown[] = [];
          const whereParts: string[] = [];
          if (caller.role === 'Teacher' && createdByCol) {
            params.push(caller.userId);
            whereParts.push(`${quoteIdent(createdByCol)}::text = $1`);
          }
          if (statusCol) {
            whereParts.push(`COALESCE(${quoteIdent(statusCol)}, 'PUBLISHED') <> 'DRAFT'`);
          }
          const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

          const lpRes = await pool.query<{
            id: string;
            title: string;
            goals: string | null;
            act_ids: string[] | null;
          }>(
            `SELECT "id"::text AS id,
                    "title",
                    ${goalsCol ? `${quoteIdent(goalsCol)}::text` : `''`} AS goals,
                    ${activityIdsCol ? quoteIdent(activityIdsCol) : `'{}'::text[]`} AS act_ids
             FROM "lesson_plans"
             ${whereSql}
             ORDER BY "updatedAt" DESC`,
            params,
          );

          const assignMap = new Map<string, { students: Set<string>; classes: Set<string> }>();
          if (lpRes.rows.length > 0 && schema.has('lesson_assignments')) {
            const laCols = schema.get('lesson_assignments')!;
            const planIdCol = pickCol(laCols, ['planId', 'plan_id']);
            const stuCol = pickCol(laCols, ['studentId', 'student_id']);
            const clsCol = pickCol(laCols, ['classId', 'class_id']);
            if (planIdCol && (stuCol || clsCol)) {
              const planIds = lpRes.rows.map((r) => r.id);
              const asgRes = await pool.query<{
                plan_id: string;
                stu_id: string | null;
                cls_id: string | null;
              }>(
                `SELECT ${quoteIdent(planIdCol)}::text AS plan_id,
                        ${stuCol ? `${quoteIdent(stuCol)}::text` : 'NULL'} AS stu_id,
                        ${clsCol ? `${quoteIdent(clsCol)}::text` : 'NULL'} AS cls_id
                 FROM "lesson_assignments"
                 WHERE ${quoteIdent(planIdCol)}::text = ANY($1::text[])`,
                [planIds],
              );
              for (const row of asgRes.rows) {
                let entry = assignMap.get(row.plan_id);
                if (!entry) {
                  entry = { students: new Set(), classes: new Set() };
                  assignMap.set(row.plan_id, entry);
                }
                if (row.stu_id) entry.students.add(row.stu_id);
                if (row.cls_id) entry.classes.add(row.cls_id);
              }
            }
          }

          for (const plan of lpRes.rows) {
            const targets = assignMap.get(plan.id);
            existingPlanGoals.push({
              planId: plan.id,
              title: plan.title,
              goals: (plan.goals ?? '').trim(),
              activityIds: Array.isArray(plan.act_ids) ? plan.act_ids : [],
              targetStudentIds: targets ? Array.from(targets.students) : [],
              targetClassIds: targets ? Array.from(targets.classes) : [],
            });
          }
        } catch {
          // Gracefully degrade if M3 lesson_plans / lesson_assignments are not yet pushed
        }
      }

      return {
        authorizedClasses,
        availableActivities,
        referenceMediaByWord,
        existingPlanGoals,
        capabilities: {
          lessonPlansAvailable,
          lessonActivitiesAvailable,
        },
      };
    },
  };
}
