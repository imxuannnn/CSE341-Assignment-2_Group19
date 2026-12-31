-- Report gap closure migration:
-- #2 Teacher-assisted student access (Student.accessMethod)
-- #3 Learner preferences (prefTextToSpeech, prefAudioMode, prefFontScale)
-- #4 Student learning level & individual goals (learningLevel, individualGoals)
-- #5 Minor items: Classroom.classType, LessonActivity.approvedBy/approvedAt,
--    LessonPlan.startDate/endDate/status, StudentActivityProgress table.

ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "prefTextToSpeech" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "prefAudioMode" TEXT NOT NULL DEFAULT 'BOTH',
  ADD COLUMN IF NOT EXISTS "prefFontScale" DOUBLE PRECISION NOT NULL DEFAULT 1.125,
  ADD COLUMN IF NOT EXISTS "learningLevel" TEXT NOT NULL DEFAULT 'BEGINNER',
  ADD COLUMN IF NOT EXISTS "individualGoals" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "accessMethod" TEXT NOT NULL DEFAULT 'PICTURE_PIN';

ALTER TABLE "classes"
  ADD COLUMN IF NOT EXISTS "classType" TEXT NOT NULL DEFAULT '';

ALTER TABLE "lesson_activities"
  ADD COLUMN IF NOT EXISTS "approvedBy" UUID,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);

ALTER TABLE "lesson_plans"
  ADD COLUMN IF NOT EXISTS "startDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PUBLISHED';

CREATE TABLE IF NOT EXISTS "student_activity_progress" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "studentId" UUID NOT NULL,
  "activityId" TEXT NOT NULL,
  "progressStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED',
  "timeSpentSeconds" INTEGER NOT NULL DEFAULT 0,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_activity_progress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_activity_progress_studentId_activityId_key"
  ON "student_activity_progress"("studentId", "activityId");

CREATE INDEX IF NOT EXISTS "student_activity_progress_studentId_idx"
  ON "student_activity_progress"("studentId");
