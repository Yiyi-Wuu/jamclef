/*
  Warnings:

  - Added the required column `audioKey` to the `Jam` table without a default value. This is not possible if the table is not empty.
  - Added the required column `audioKey` to the `Layer` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Jam" ADD COLUMN     "audioKey" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Layer" ADD COLUMN     "audioKey" TEXT NOT NULL;
