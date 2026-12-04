// Settings for the Prisma command-line tool (generate, migrate, studio).
// The database address comes from DATABASE_URL in the repo's .env file.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "prisma/config";

const envFile = join(import.meta.dirname, "../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // `prisma generate` doesn't connect, so an empty address is fine in CI.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
