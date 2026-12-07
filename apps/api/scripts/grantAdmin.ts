// Makes a user a moderator, or takes it away:
//   npm run admin:grant -w apps/api -- someone@example.com
//   npm run admin:grant -w apps/api -- someone@example.com --remove
// They must have signed in once, so their account exists.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "../src/db";

const envFile = join(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error("Usage: npm run admin:grant -w apps/api -- <email> [--remove]");
  process.exit(1);
}

const db = createDb();
const isAdmin = flag !== "--remove";
const { count } = await db.user.updateMany({ where: { email }, data: { isAdmin } });
await db.$disconnect();

if (count === 0) {
  console.error(`No account for ${email}. Sign in once first.`);
  process.exit(1);
}
console.log(isAdmin ? `${email} is now a moderator.` : `${email} is no longer a moderator.`);
