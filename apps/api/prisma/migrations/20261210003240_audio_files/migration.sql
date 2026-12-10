-- CreateEnum
CREATE TYPE "AudioStatus" AS ENUM ('waiting', 'ready', 'failed');

-- CreateTable
CREATE TABLE "AudioFile" (
    "key" TEXT NOT NULL,
    "status" "AudioStatus" NOT NULL DEFAULT 'waiting',
    "flacKey" TEXT,
    "durationSeconds" DOUBLE PRECISION,
    "sampleRate" INTEGER,
    "channels" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudioFile_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AudioFile_status_createdAt_idx" ON "AudioFile"("status", "createdAt");

-- Files saved before this table existed start as waiting, so the worker's
-- sweep processes them too. Nothing is deleted.
INSERT INTO "AudioFile" ("key", "updatedAt")
SELECT "audioKey", CURRENT_TIMESTAMP FROM "Jam"
UNION
SELECT "audioKey", CURRENT_TIMESTAMP FROM "Layer";

-- AddForeignKey
ALTER TABLE "Jam" ADD CONSTRAINT "Jam_audioKey_fkey" FOREIGN KEY ("audioKey") REFERENCES "AudioFile"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Layer" ADD CONSTRAINT "Layer_audioKey_fkey" FOREIGN KEY ("audioKey") REFERENCES "AudioFile"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
