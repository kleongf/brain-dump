import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

/** Tries the way from dump to graph with the real models. */
export default defineConfig({
  resolve: { alias: { "@shared": resolve("src/shared") } },
  test: { include: ["tests/trial/**/*.test.ts"], fileParallelism: false },
});
