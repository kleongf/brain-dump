import { afterAll, beforeAll, expect, test } from "vitest";
import { resolve } from "node:path";
import { FOUND } from "../../src/main/config";
import { answersTo, meaningOf } from "../../src/main/graph/find";
import { MeaningModel } from "../../src/main/models";
import { SPACES } from "./ideas";
import { ASKED } from "./questions";

/** Does the real model find the right ideas for a question? In percent, but for the last. */
const LIMITS = { anyFound: 95, found: 82, toNothing: 80, othersEach: 3 };

const meaning = new MeaningModel(
  () => {},
  () => {},
);

beforeAll(async () => {
  meaning.start({
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve("python"),
  });
  await meaning.ready();
}, 300_000);
afterAll(() => meaning.stop());

test("a question finds the ideas that have to do with it", { timeout: 600_000 }, async () => {
  const count = { asked: 0, any: 0, wanted: 0, found: 0, others: 0, nothing: 0, right: 0 };
  for (const [space, questions] of Object.entries(ASKED)) {
    const { ideas } = SPACES[space]!;
    const vectors = await meaning.read(ideas.map(meaningOf), "idea");
    const among = ideas.map(({ id }, index) => ({ id, vector: vectors[index]! }));
    for (const [question, wanted] of questions) {
      const [vector] = await meaning.read([question], "question");
      const found = answersTo(vector!, among, FOUND).map(Number);
      if (!wanted.length) {
        count.nothing++;
        if (!found.length) count.right++;
        continue;
      }
      const good = found.filter((id) => wanted.includes(id)).length;
      if (!good) console.log(`Finds nothing that fits: ${question}`);
      count.asked++;
      count.any += good ? 1 : 0;
      count.wanted += wanted.length;
      count.found += good;
      count.others += found.length - good;
    }
  }
  const part = (some: number, all: number) => Math.round((some / all) * 100);
  const result = {
    anyFound: part(count.any, count.asked),
    found: part(count.found, count.wanted),
    toNothing: part(count.right, count.nothing),
    othersEach: count.others / count.asked,
  };
  console.log(`Search: ${JSON.stringify(result)}`);
  expect.soft(result.anyFound).toBeGreaterThanOrEqual(LIMITS.anyFound);
  expect.soft(result.found).toBeGreaterThanOrEqual(LIMITS.found);
  expect.soft(result.toNothing).toBeGreaterThanOrEqual(LIMITS.toNothing);
  expect.soft(result.othersEach).toBeLessThanOrEqual(LIMITS.othersEach);
});
