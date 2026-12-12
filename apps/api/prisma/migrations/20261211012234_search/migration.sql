-- pg_trgm splits text into 3-letter pieces and indexes them, so
-- "title contains ..." searches use an index instead of reading every row.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "Jam_title_idx" ON "Jam" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "User_name_idx" ON "User" USING GIN ("name" gin_trgm_ops);
