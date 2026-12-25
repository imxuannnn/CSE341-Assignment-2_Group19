-- CreateTable
CREATE TABLE "lesson_plans" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "goals" TEXT NOT NULL DEFAULT '',
    "activityIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_assignments" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "studentId" UUID,
    "classId" TEXT,
    "assignedBy" UUID NOT NULL,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_transactions" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "activityRef" TEXT NOT NULL,
    "activityTitle" TEXT NOT NULL DEFAULT '',
    "points" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'Completed an activity',
    "badgeAwarded" TEXT,
    "completionKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reward_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lesson_plans_createdBy_idx" ON "lesson_plans"("createdBy");
CREATE INDEX "lesson_assignments_planId_idx" ON "lesson_assignments"("planId");
CREATE INDEX "lesson_assignments_studentId_idx" ON "lesson_assignments"("studentId");
CREATE INDEX "lesson_assignments_classId_idx" ON "lesson_assignments"("classId");
CREATE UNIQUE INDEX "reward_transactions_completionKey_key" ON "reward_transactions"("completionKey");
CREATE INDEX "reward_transactions_studentId_createdAt_idx" ON "reward_transactions"("studentId", "createdAt");

-- AddForeignKey
ALTER TABLE "lesson_assignments" ADD CONSTRAINT "lesson_assignments_planId_fkey" FOREIGN KEY ("planId") REFERENCES "lesson_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
