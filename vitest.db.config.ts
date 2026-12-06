// Tests that use a real Postgres: `npm run test:db`.
// They use a separate database whose name ends in "_test" (jamclef_test by
// default), which the setup creates and migrates, and the tests empty.
import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

/** TEST_DATABASE_URL if set, otherwise DATABASE_URL with "_test" added to the name. */
function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL or DATABASE_URL (see .env.example)");
  }
  const url = new URL(process.env.DATABASE_URL);
  url.pathname += "_test";
  return url.toString();
}

const TEST_DATABASE_URL = testDatabaseUrl();
process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;

export default defineConfig({
  test: {
    include: ["apps/*/src/**/*.db.test.ts"],
    globalSetup: ["apps/api/src/test/dbSetup.ts"],
    env: { TEST_DATABASE_URL, NODE_ENV: "test" },
    // Test files share one database, so they run one at a time.
    fileParallelism: false,
  },
});
