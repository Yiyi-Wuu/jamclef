-- Every jam now needs an owner and every layer an author. Jams saved before
-- sign-in existed have neither, so they are deleted (their layers go with them).
DELETE FROM "Jam";

-- CreateEnum
CREATE TYPE "LayerStatus" AS ENUM ('pending', 'approved', 'declined');

-- AlterTable
ALTER TABLE "Jam" ADD COLUMN     "ownerId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Layer" ADD COLUMN     "authorId" TEXT NOT NULL,
ADD COLUMN     "status" "LayerStatus" NOT NULL DEFAULT 'pending';

-- CreateIndex
CREATE INDEX "Jam_ownerId_idx" ON "Jam"("ownerId");

-- CreateIndex
CREATE INDEX "Layer_authorId_idx" ON "Layer"("authorId");

-- AddForeignKey
ALTER TABLE "Jam" ADD CONSTRAINT "Jam_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Layer" ADD CONSTRAINT "Layer_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
