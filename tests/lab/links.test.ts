import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CANDIDATES, SAME_FROM, SAME_LIKELY } from "../../src/main/config";
import { meaningOf, nearest } from "../../src/main/graph/find";
import {
  chooseLinks,
  closeness,
  gradeOf,
  gradePrompt,
  readReason,
  reasonPrompt,
  samePrompt,
  yesOf,
} from "../../src/main/graph/link";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { type LabIdea, SPACES, TWICE } from "./ideas";

/**
 * Do the real models link ideas as a person would? Every pair here was judged
 * by hand. Run this after a change to the prompts in graph/link.ts or to the
 * numbers in config.ts. All that was measured goes to LAB_RESULT, so that
 * other numbers can be tried out without the models.
 */
const path = process.env.LAB_RESULT ?? resolve("lab-links.json");
/**
 * A little below what was measured when the numbers in config.ts were chosen.
 * Ideas that wrongly become one are worse than ideas that are only linked.
 */
const LIMITS = { found: 70, nonsense: 20, joined: 50, wronglyJoined: 0 };

const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;

beforeAll(async () => {
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve("python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

const ask = async (messages: PromptMessage[]) => weigh(await chat.server(signal), messages, signal);
const say = async (messages: PromptMessage[]) => {
  const sampling = { temperature: 0, top_p: 1, top_k: 1 };
  const options = { sampling, maxTokens: 32, signal };
  return (await write(await chat.server(signal), messages, options)).text;
};
const part = (count: number, of: number) => Math.round((count / of) * 100);

/** Other ways to ask for a reason, to compare them by reading. */
const REASONS: Record<string, string> = {
  because: `You get two ideas from one person's notes. Finish this sentence for them: "These belong together because ...". Use 3 to 9 words. Say only what is in the notes. Answer with the end of the sentence only.

Example:
Idea A: Buy pots of 20 liters · Clay ones dry out
Idea B: Grow tomatoes on the balcony · They need room for roots
Answer: tomatoes need room for their roots`,
  about: `You get two ideas from one person's notes. Name what both of them are about, in 1 to 4 words, so that it fits behind "Both are about". Be as exact as you can. Answer with those words only.

Example:
Idea A: Buy pots of 20 liters · Clay ones dry out
Idea B: Grow tomatoes on the balcony · They need room for roots
Answer: pots for the tomatoes`,
};
const TRUE = `You get two ideas from one person's notes, and a sentence about how they belong together. Is the sentence true, and does it make sense, going by the notes alone? Answer only yes or no.`;

test("links are those that a person would draw", { timeout: 60 * 60_000 }, async () => {
  const lines: string[] = [];
  const drawn = { strong: 0, fine: 0, no: 0 };
  let wanted = 0;
  for (const [space, { ideas, strong, fine }] of Object.entries(SPACES)) {
    if (process.env.LAB_SPACE && process.env.LAB_SPACE !== space) continue;
    const vectors = await meaning.read(ideas.map(meaningOf), "idea");
    const labelOf = (a: LabIdea, b: LabIdea) => {
      const is = (list: string) => list.split(" ").includes(`${a.id}-${b.id}`);
      return is(strong) ? "strong" : is(fine) ? "fine" : "no";
    };
    wanted += strong.split(" ").length;
    for (const [index, idea] of ideas.entries()) {
      const before = ideas.slice(0, index).map(({ id }, at) => ({ id, vector: vectors[at]! }));
      const rated = [];
      for (const { id, score } of nearest(vectors[index]!, before, CANDIDATES)) {
        const other = ideas.find((one) => one.id === id)!;
        const grade = gradeOf(await ask(gradePrompt(idea, other)));
        rated.push({ other, likeness: score, grade, closeness: closeness(score, grade) });
      }
      const chosen = chooseLinks(rated);
      for (const one of rated) {
        const { other, likeness, grade } = one;
        const label = labelOf(other, idea);
        const titles = [other.title, idea.title];
        const result: Record<string, unknown> = { space, titles, label, likeness, grade };
        if (chosen.includes(one)) {
          drawn[label]++;
          const prompt = reasonPrompt(idea, other);
          const user = prompt[1]!.content;
          const reasons: Record<string, unknown> = {};
          const check = async (reason: string) => {
            const content = user.replace("Answer:", `Sentence: ${reason}\nAnswer:`);
            const messages: PromptMessage[] = [
              { role: "system", content: TRUE },
              { role: "user", content },
            ];
            return yesOf(await ask(messages));
          };
          const short = await say(prompt);
          reasons.short = [short, await check(short), readReason(short, idea, other)];
          for (const [name, system] of Object.entries(REASONS)) {
            const text = await say([
              { role: "system", content: system },
              { role: "user", content: user },
            ]);
            reasons[name] = [text, await check(text)];
          }
          result.reasons = reasons;
        }
        lines.push(JSON.stringify(result));
      }
    }
  }
  const all = drawn.strong + drawn.fine + drawn.no;
  const result = { found: part(drawn.strong, wanted), nonsense: part(drawn.no, all), ...drawn };
  writeFileSync(path, `${lines.join("\n")}\n`);
  console.log(`Links: ${JSON.stringify(result)}. Everything is in ${path}`);
  expect.soft(result.found, "links that should be there").toBeGreaterThanOrEqual(LIMITS.found);
  expect.soft(result.nonsense, "links that make no sense").toBeLessThanOrEqual(LIMITS.nonsense);
});

test("ideas that are the same become one, and others do not", { timeout: 600_000 }, async () => {
  const count = { same: 0, joined: 0, wronglyJoined: 0 };
  for (const [a, b, same] of TWICE) {
    const [one, other] = await meaning.read([a, b].map(meaningOf), "idea");
    const alike = nearest(one!, [{ id: "b", vector: other! }], 1, SAME_FROM).length > 0;
    const joined = alike && yesOf(await ask(samePrompt(b, a))) >= SAME_LIKELY;
    if (same) count.same++;
    if (joined) count[same ? "joined" : "wronglyJoined"]++;
  }
  console.log(`Same: ${JSON.stringify(count)}`);
  expect.soft(part(count.joined, count.same)).toBeGreaterThanOrEqual(LIMITS.joined);
  expect.soft(count.wronglyJoined).toBeLessThanOrEqual(LIMITS.wronglyJoined);
});
