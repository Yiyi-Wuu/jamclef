// One test runner for the whole repo. `npm test` at the root finds every
// *.test.ts / *.test.tsx file in every package.
// Tests that need Postgres (*.db.test.ts) run separately with `npm run test:db`,
// so `npm test` works without Docker.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/*.db.test.ts"],
  },
});
