// Starts the API server on a port.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildApp } from "./app";
import { bullmqAudioJobs } from "./audioJobs";
import { createAuth } from "./auth";
import { createDb } from "./db";
import { createStorage, s3AudioStore } from "./storage";

// Settings (database and storage addresses) come from the repo's .env in
// development. In production the host sets them instead.
const envFile = join(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 3000);
const db = createDb();
const app = buildApp({
  db,
  audio: s3AudioStore(createStorage()),
  auth: createAuth(db),
  jobs: bullmqAudioJobs(),
});

try {
  await app.listen({ port, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
