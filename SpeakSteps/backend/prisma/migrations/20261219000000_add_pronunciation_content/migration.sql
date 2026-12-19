-- CreateTable
CREATE TABLE "lesson_activities" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "activityType" TEXT NOT NULL DEFAULT 'WORD',
    "difficultyLevel" TEXT NOT NULL DEFAULT 'BEGINNER',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "classIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pronunciation_targets" (
    "id" UUID NOT NULL,
    "lessonActivityId" UUID NOT NULL,
    "targetText" TEXT NOT NULL,
    "phonemes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "referenceAudioUrl" TEXT NOT NULL DEFAULT '',
    "referenceAudioPath" TEXT NOT NULL DEFAULT '',
    "articulationGuidance" TEXT NOT NULL,
    "articulationImageUrl" TEXT NOT NULL DEFAULT '',
    "articulationImagePath" TEXT NOT NULL DEFAULT '',
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pronunciation_targets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lesson_activities_createdBy_idx" ON "lesson_activities"("createdBy");

-- CreateIndex
CREATE INDEX "lesson_activities_isPublished_idx" ON "lesson_activities"("isPublished");

-- CreateIndex
CREATE INDEX "pronunciation_targets_lessonActivityId_orderIndex_idx" ON "pronunciation_targets"("lessonActivityId", "orderIndex");

-- AddForeignKey
ALTER TABLE "pronunciation_targets" ADD CONSTRAINT "pronunciation_targets_lessonActivityId_fkey" FOREIGN KEY ("lessonActivityId") REFERENCES "lesson_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

