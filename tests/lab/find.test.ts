import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { FOUND, LOOKED_AT, LOOKED_AT_FROM } from "../../src/main/config";
import { fitsPrompt } from "../../src/main/graph/ask";
import {
  answersTo,
  chooseAnswers,
  meaningOf,
  nearest,
  type Vector,
} from "../../src/main/graph/find";
import { yesOf } from "../../src/main/graph/link";
import { weigh } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { type LabIdea, SPACES } from "./ideas";
import { ASKED } from "./questions";
import { Recording } from "./recording";

/**
 * Do the real models find the right ideas for a question? What the chat model
 * says about each goes to LAB_ANSWERS, if it is set.
 */
interface Limits {
  /** In percent of the questions that have an answer. */
  anyFound: number;
  /** In percent of the ideas that belong to a question. */
  found: number;
  /** In percent of the questions that nothing here is about. */
  toNothing: number;
  /** How many ideas a question gets that do not fit. */
  othersEach: number;
}

const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;

beforeAll(async () => {
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

type Find = (
  question: string,
  vector: Float32Array,
  among: Vector[],
  ideas: LabIdea[],
) => string[] | Promise<string[]>;

async function measure(name: string, find: Find, limits: Limits): Promise<void> {
  const count = { asked: 0, any: 0, wanted: 0, found: 0, others: 0, nothing: 0, right: 0 };
  for (const [space, questions] of Object.entries(ASKED)) {
    const { ideas } = SPACES[space]!;
    const vectors = await meaning.read(ideas.map(meaningOf), "idea");
    const among = ideas.map(({ id }, index) => ({ id, vector: vectors[index]! }));
    for (const [question, wanted] of questions) {
      const [vector] = await meaning.read([question], "question");
      const found = (await find(question, vector!, among, ideas)).map(Number);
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
  console.log(`${name}: ${JSON.stringify(result)}`);
  expect.soft(result.anyFound).toBeGreaterThanOrEqual(limits.anyFound);
  expect.soft(result.found).toBeGreaterThanOrEqual(limits.found);
  expect.soft(result.toNothing).toBeGreaterThanOrEqual(limits.toNothing);
  expect.soft(result.othersEach).toBeLessThanOrEqual(limits.othersEach);
}

test("a search finds the ideas that have to do with it", { timeout: 600_000 }, () =>
  measure("Search", (_, vector, among) => answersTo(vector, among, FOUND), {
    anyFound: 95,
    found: 82,
    toNothing: 80,
    othersEach: 3,
  }),
);

test("an answer gets the ideas that belong in it", { timeout: 600_000 }, () => {
  const answers = new Recording(process.env.LAB_ANSWERS, false);
  const find: Find = async (question, vector, among, ideas) => {
    const rated = [];
    for (const { id, score } of nearest(vector, among, LOOKED_AT, LOOKED_AT_FROM)) {
      const prompt = fitsPrompt(
        question,
        ideas.find((one) => one.id === id)!,
      );
      const likely = await answers.get(prompt, async () =>
        yesOf(await weigh(await chat.server(signal), prompt, signal)),
      );
      rated.push({ id, likeness: score, likely });
    }
    return chooseAnswers(rated).map(({ id }) => id);
  };
  return measure("Answers", find, { anyFound: 95, found: 86, toNothing: 85, othersEach: 2 });
});
