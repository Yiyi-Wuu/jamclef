-- DropIndex
DROP INDEX "Jam_ownerId_idx";

-- CreateIndex
CREATE INDEX "Jam_ownerId_createdAt_idx" ON "Jam"("ownerId", "createdAt" DESC);
