import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    "dist/",
    "dist-cloud/",
    "node_modules/",
    "test-results/",
    "playwright-report/",
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ["api/**", "server/**", "scripts/**"],
    languageOptions: {
      globals: globals.node,
    },
  },
]);
