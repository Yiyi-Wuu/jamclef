-- Time signatures beyond x/4: the bottom number. Existing jams were all x/4.
ALTER TABLE "Jam" ADD COLUMN "beatUnit" INTEGER NOT NULL DEFAULT 4;
