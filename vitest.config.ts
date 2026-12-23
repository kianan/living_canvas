import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Simulations of whole minutes take a few times longer on GitHub's machines.
    testTimeout: process.env.GITHUB_ACTIONS ? 30_000 : 5_000,
    include: [
      "src/**/*.test.ts",
      "server/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
  },
});
