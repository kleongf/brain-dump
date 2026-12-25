import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

/** Collects numbers from the real models, to choose prompts and limits by. */
export default defineConfig({
  resolve: { alias: { "@shared": resolve("src/shared") } },
  test: { include: ["tests/lab/**/*.test.ts"], fileParallelism: false },
});
