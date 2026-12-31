-- Cleanup unused legacy table/columns and add daily-goal streak tracking on students.

DROP TABLE IF EXISTS "learning_activities";

ALTER TABLE "pronunciation_targets"
  DROP COLUMN IF EXISTS "referenceAudioUrl",
  DROP COLUMN IF EXISTS "referenceAudioPath";

ALTER TABLE "students"
  ALTER COLUMN "dailyGoalWords" SET DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "dailyGoalDate" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "currentStreak" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "longestStreak" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastGoalCompletedDate" TEXT NOT NULL DEFAULT '';
