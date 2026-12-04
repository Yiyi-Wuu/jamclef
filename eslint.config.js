// ESLint config: finds likely bugs. Prettier handles formatting, so the
// formatting rules are switched off at the end to avoid conflicts.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**", "**/generated/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Names starting with "_" are allowed to be unused (a common convention).
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Scripts in the scripts/ folder run in Node.
    files: ["scripts/**"],
    languageOptions: { globals: globals.node },
  },
  {
    // Server code runs in Node.
    files: ["apps/api/**", "apps/worker/**", "packages/**", "*.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    // Website code runs in the browser and uses React.
    files: ["apps/web/**"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  prettier,
);
