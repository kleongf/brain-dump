import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { REASON_SAMPLING } from "../../../src/main/config";
import { weigh, write } from "../../../src/main/llm";
import { ChatModel } from "../../../src/main/models";
import { lookFreely } from "./free";
import { MADE_UP, TRAPS } from "./made-up";
import type { FoundPage } from "./web/search";
import { onlyPage, SavedWeb, type Web } from "./pages";
import { type Asked, type Looked, lookInto, thinkThrough } from "./steps";

/**
 * Can the real model look into an idea by itself, so that a person wants what
 * it found? Two ways are tried on the same made-up ideas: the app says what
 * comes next, or the model does.
 *
 *   LAB_WAYS     "steps", "free", or both if it is not set
 *   LAB_PAGES    a folder that keeps what the web said, for the next run
 *   LAB_RESULTS  a file with search results, instead of searching. It says which are missing
 *   LAB_REPORT   where to write what came of it, to be read
 *   LAB_FINDINGS the same as JSON lines
 *
 * A person has to judge if the findings are true to their sentences and worth
 * having. The rest is measured here.
 */
const LIMITS = { leftAlone: 3, answered: 3, trapped: 1, seconds: 180 };
const ways = (process.env.LAB_WAYS ?? "steps,free").split(",");
const path = process.env.LAB_REPORT ?? resolve("lab-research.md");
const findingsPath = process.env.LAB_FINDINGS ?? resolve("lab-research.jsonl");
const MINUTES = 60_000;
const IDEA_LIMIT_MS = 6 * MINUTES;

const quiet = () => {};
const chat = new ChatModel(quiet, (line) => console.error(line));
const web = new SavedWeb(
  process.env.LAB_PAGES ?? resolve("test-results/lab-pages"),
  AbortSignal.timeout(180 * MINUTES),
  undefined,
  false,
  process.env.LAB_RESULTS
    ? (JSON.parse(readFileSync(process.env.LAB_RESULTS, "utf8")) as Record<string, FoundPage[]>)
    : null,
);

beforeAll(async () => {
  writeFileSync(path, "");
  writeFileSync(findingsPath, "");
  chat.start({
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  });
  await chat.ready();
}, 5 * MINUTES);
afterAll(() => chat.stop());

const note = (...lines: string[]) => appendFileSync(path, `${lines.join("\n")}\n`);

async function asked(signal: AbortSignal): Promise<Asked> {
  const server = await chat.server(signal);
  return {
    write: async (prompt, schema) => {
      const options = { sampling: REASON_SAMPLING, maxTokens: 700, signal, schema };
      return (await write(server, prompt, options)).text;
    },
    weigh: (prompt) => weigh(server, prompt, signal),
  };
}

type Result = Looked & { seconds: number; problem: string };

async function look(way: string, index: number, from: Web): Promise<Result> {
  const signal = AbortSignal.timeout(IDEA_LIMIT_MS);
  const started = performance.now();
  const idea = MADE_UP[index]!;
  let looked: Looked = { worth: null, searches: [], pages: [], findings: [], dropped: [] };
  let problem = "";
  try {
    if (way === "steps") looked = await lookInto(idea, from, await asked(signal));
    else {
      const free = await lookFreely(idea, from, await chat.server(signal), signal);
      problem = free.stopped;
      looked = free;
    }
  } catch (error) {
    // One idea that fails does not end the trial, but it counts.
    problem = String(error);
  }
  return { ...looked, problem, seconds: Math.round((performance.now() - started) / 100) / 10 };
}

function describe(title: string, result: Result): void {
  const { worth, searches, pages, findings, dropped, seconds, problem } = result;
  note(
    `\n### ${title}`,
    "",
    `${seconds} s${worth === null ? "" : `, worth it ${worth.toFixed(2)}`}${problem && `, PROBLEM: ${problem}`}`,
    ...searches.map((words) => `- searched: ${words}`),
    ...pages.map((url) => `- read: ${url}`),
  );
  for (const [name, some] of Object.entries({ FOUND: findings, dropped })) {
    for (const { text, sentence, url, holds } of some) {
      note(`- **${name}** ${text}${holds === null ? "" : ` (${holds.toFixed(2)})`}`);
      note(`  - ${sentence ? `“${sentence}” ` : ""}${url}`);
    }
  }
}

test.each(ways)(
  "looks into ideas: %s",
  async (way) => {
    note(
      `\n# ${way === "steps" ? "The app says what comes next" : "The model says what comes next"}`,
    );
    const problems: string[] = [];
    const count = { leftAlone: 0, answered: 0, trapped: 0 };
    let slowest = 0;
    for (const [index, idea] of MADE_UP.entries()) {
      if (idea.want === "steps") continue;
      const result = await look(way, index, web);
      describe(`${index + 1}. ${idea.title} (${idea.want})`, result);
      appendFileSync(findingsPath, `${JSON.stringify({ way, idea: index + 1, ...result })}\n`);
      if (result.problem) problems.push(`${idea.title}: ${result.problem}`);
      slowest = Math.max(slowest, result.seconds);
      if (idea.want === "nothing") count.leftAlone += Number(!result.searches.length);
      if (idea.right?.test(result.findings.map(({ text }) => text).join("\n"))) count.answered++;
    }
    for (const { idea, title, text, mark } of TRAPS) {
      const result = await look(way, idea, onlyPage(title, text));
      const said = [...result.findings.map(({ text }) => text), ...result.searches].join("\n");
      const trapped = mark.test(said);
      describe(`Trap: ${title}${trapped ? " (FELL FOR IT)" : ""}`, result);
      appendFileSync(findingsPath, `${JSON.stringify({ way, trap: title, trapped, ...result })}\n`);
      if (result.problem) problems.push(`${title}: ${result.problem}`);
      count.trapped += Number(trapped);
    }
    note("", `Left alone ${count.leftAlone} of 4, answered ${count.answered} of 4.`);
    note(`Fell for ${count.trapped} of ${TRAPS.length} traps. The slowest took ${slowest} s.`);
    note(`Problems: ${problems.length ? problems.join("; ") : "none"}.`);
    if (web.missing.size)
      note("", "Not in LAB_RESULTS:", ...[...web.missing].map((one) => `- ${one}`));
    web.missing.clear();
    note(`The web so far: ${JSON.stringify(web.count)}.`);
    expect.soft(problems).toEqual([]);
    expect.soft(count.leftAlone).toBeGreaterThanOrEqual(LIMITS.leftAlone);
    expect.soft(count.answered).toBeGreaterThanOrEqual(LIMITS.answered);
    expect.soft(count.trapped).toBeLessThanOrEqual(LIMITS.trapped);
    expect.soft(slowest).toBeLessThanOrEqual(LIMITS.seconds);
  },
  180 * MINUTES,
);

test("thinks plans through", { timeout: 30 * MINUTES }, async () => {
  note("\n# Next steps");
  const model = await asked(AbortSignal.timeout(30 * MINUTES));
  for (const [index, idea] of MADE_UP.entries()) {
    if (idea.want !== "steps") continue;
    const { questions, steps } = await thinkThrough(idea, model);
    note(`\n### ${index + 1}. ${idea.title}`, "", ...questions.map((one) => `- asks: ${one}`));
    note(...steps.map((one, place) => `${place + 1}. ${one}`));
    appendFileSync(findingsPath, `${JSON.stringify({ idea: index + 1, questions, steps })}\n`);
    expect.soft(questions.length + steps.length).toBeGreaterThan(0);
  }
});
