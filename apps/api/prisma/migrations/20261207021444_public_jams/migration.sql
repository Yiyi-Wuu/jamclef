-- AlterTable
ALTER TABLE "Jam" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Jam_isPublic_createdAt_idx" ON "Jam"("isPublic", "createdAt" DESC);
