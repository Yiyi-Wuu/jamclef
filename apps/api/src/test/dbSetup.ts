// Runs once before the database tests: creates the test database if it's
// missing and applies every migration to it.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import pg from "pg";

const API_DIR = join(import.meta.dirname, "../..");

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  const name = url.pathname.slice(1);
  // Tests delete every row, so they refuse any database not named "…_test".
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to run tests against "${name}": its name must end in "_test"`);
  }

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (found.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: "pipe",
  });
}
