// One test runner for the whole repo. `npm test` at the root finds every
// *.test.ts / *.test.tsx file in every package.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
  },
});
