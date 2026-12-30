-- AlterTable
ALTER TABLE "pronunciation_targets" ADD COLUMN "referenceVideoPath" TEXT NOT NULL DEFAULT '',
ADD COLUMN "referenceVideoUrl" TEXT NOT NULL DEFAULT '';
