-- AlterTable
ALTER TABLE "AudioFile" ADD COLUMN     "loudnessLufs" DOUBLE PRECISION,
ADD COLUMN     "peaks" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "AudioFile_status_version_idx" ON "AudioFile"("status", "version");
