import { defineConfig } from "@playwright/test";

/** Needs a Mac, and the app that "npm run package" built. */
export default defineConfig({
  testDir: "tests/packaged",
  outputDir: "test-results/packaged",
  workers: 1,
  // Installing Python and its packages is part of it.
  timeout: 10 * 60_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
});
