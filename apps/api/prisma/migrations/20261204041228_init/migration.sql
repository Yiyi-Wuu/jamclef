-- CreateEnum
CREATE TYPE "LayerKind" AS ENUM ('take', 'upload');

-- CreateTable
CREATE TABLE "Jam" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "bpm" DOUBLE PRECISION NOT NULL,
    "beatsPerBar" INTEGER NOT NULL,
    "bars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Jam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Layer" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "LayerKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "jamId" UUID NOT NULL,
    "volume" DOUBLE PRECISION NOT NULL,
    "offset" DOUBLE PRECISION NOT NULL,
    "muted" BOOLEAN NOT NULL,
    "trimStart" DOUBLE PRECISION NOT NULL,
    "trimEnd" DOUBLE PRECISION NOT NULL,
    "audioStart" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Layer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Layer_jamId_idx" ON "Layer"("jamId");

-- AddForeignKey
ALTER TABLE "Layer" ADD CONSTRAINT "Layer_jamId_fkey" FOREIGN KEY ("jamId") REFERENCES "Jam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
