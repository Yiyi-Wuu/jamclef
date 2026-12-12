-- Sharing like Google Docs: each jam gets one access setting instead of the
-- isPublic switch, plus a list of people added by email. Users can upload
-- their own profile picture.

-- CreateEnum
CREATE TYPE "JamAccess" AS ENUM ('private', 'link', 'public');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('listener', 'contributor');

-- Jams that were on Explore stay public; the rest stay link-only, as before.
ALTER TABLE "Jam" ADD COLUMN "access" "JamAccess" NOT NULL DEFAULT 'link';
UPDATE "Jam" SET "access" = 'public' WHERE "isPublic";

-- DropIndex
DROP INDEX "Jam_isPublic_createdAt_idx";

-- AlterTable
ALTER TABLE "Jam" DROP COLUMN "isPublic";

-- AlterTable
ALTER TABLE "User" ADD COLUMN "avatarKey" TEXT;

-- CreateTable
CREATE TABLE "JamMember" (
    "jamId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JamMember_pkey" PRIMARY KEY ("jamId","email")
);

-- CreateIndex
CREATE INDEX "JamMember_email_idx" ON "JamMember"("email");

-- CreateIndex
CREATE INDEX "Jam_access_createdAt_idx" ON "Jam"("access", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "JamMember" ADD CONSTRAINT "JamMember_jamId_fkey" FOREIGN KEY ("jamId") REFERENCES "Jam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
