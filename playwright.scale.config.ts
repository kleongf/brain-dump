import { defineConfig } from "@playwright/test";

/** Times the app with thousands of made-up ideas. One at a time, so that nothing else slows it down. */
export default defineConfig({
  globalSetup: "./tests/setup.ts",
  testDir: "tests/scale",
  outputDir: "test-results/scale",
  workers: 1,
  timeout: 20 * 60_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
});
