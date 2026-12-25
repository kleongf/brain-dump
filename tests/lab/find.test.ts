import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { likeness, meaningOf } from "../../src/main/graph/find";
import { MeaningModel } from "../../src/main/models";
import { SPACES } from "./ideas";
import { ASKED } from "./questions";

/**
 * Does the real model find the right ideas for a question? Writes how alike the
 * question is to each idea, and to each part of it, to FIND_RESULT, so that
 * other ways to choose can be tried out without the model.
 */
const path = process.env.FIND_RESULT ?? resolve("lab-find.json");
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
  const lines: string[] = [];
  let first = 0;
  let asked = 0;
  for (const [space, questions] of Object.entries(ASKED)) {
    const { ideas } = SPACES[space]!;
    const whole = await meaning.read(ideas.map(meaningOf), "idea");
    const titles = await meaning.read(
      ideas.map(({ title }) => title),
      "idea",
    );
    const notes: Float32Array[][] = [];
    const named: Float32Array[][] = [];
    for (const idea of ideas) {
      notes.push(await meaning.read(idea.notes, "idea"));
      named.push(
        await meaning.read(
          idea.notes.map((note) => `${idea.title}\n${note}`),
          "idea",
        ),
      );
    }
    for (const [question, wanted] of questions) {
      const [vector] = await meaning.read([question], "question");
      const like = (other: Float32Array) => Number(likeness(vector!, other).toFixed(4));
      const scores = ideas.map(({ id }, index) => ({
        id,
        whole: like(whole[index]!),
        title: like(titles[index]!),
        notes: notes[index]!.map(like),
        named: named[index]!.map(like),
      }));
      lines.push(JSON.stringify({ space, question, wanted, scores }));
      if (!wanted.length) continue;
      asked++;
      const best = scores.toSorted((one, other) => other.whole - one.whole)[0]!;
      if (wanted.includes(Number(best.id))) first++;
    }
  }
  writeFileSync(path, `${lines.join("\n")}\n`);
  console.log(`Right at once: ${first} of ${asked}. Everything is in ${path}`);
  expect(first).toBeGreaterThan(asked / 2);
});
