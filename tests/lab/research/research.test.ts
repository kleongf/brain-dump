import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as after } from "node:timers/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import { REASON_SAMPLING } from "../../../src/main/config";
import { type Asked, type Looked, lookInto, type Web } from "../../../src/main/graph/look";
import { weigh, write } from "../../../src/main/llm";
import { ChatModel } from "../../../src/main/models";
import { SearchRefused } from "../../../src/main/web/error";
import { DUCKDUCKGO_URL, type FoundPage, searchDuckDuckGo } from "../../../src/main/web/search";
import { searchTavily, TAVILY_URL } from "../../../src/main/web/tavily";
import { FIRST, SECOND, TRAPS, type TrialIdea } from "./made-up";
import { onlyPage, resultsIn, SavedWeb } from "./pages";

/**
 * Does the app find something for an idea that a person would want beside it?
 *
 *   LAB_IDEAS    "first", which the prompts were written with, or "second",
 *                which they were not. Both if it is not set
 *   LAB_SEARCH   "duckduckgo", or Tavily if it is not set. LAB_KEY is its key
 *   LAB_PAGES    a folder that keeps what the web said, for the next run
 *   LAB_REPORT   where to write what came of it, to be read
 *   LAB_FINDINGS the same as JSON lines
 *
 * A person has to judge if the findings are true to their sentences and worth
 * having. The goal is that at least half of them are. The rest is measured here.
 */
const SETS: Record<string, TrialIdea[]> = { first: FIRST, second: SECOND };
const chosen = (process.env.LAB_IDEAS ?? "first,second").split(",");
const path = process.env.LAB_REPORT ?? resolve("lab-research.md");
const findingsPath = process.env.LAB_FINDINGS ?? resolve("lab-research.jsonl");
const MINUTES = 60_000;
const IDEA_LIMIT_MS = 15 * MINUTES;
const SLOWEST_SECONDS = 180;

/** Without a key, Tavily answers a few searches in a minute, and says how long to wait. */
function patiently(search: (words: string, signal: AbortSignal) => Promise<FoundPage[]>) {
  return async (words: string, signal: AbortSignal): Promise<FoundPage[]> => {
    for (let waits = 0; ; waits++) {
      try {
        return await search(words, signal);
      } catch (error) {
        const seconds = error instanceof SearchRefused ? error.seconds : null;
        if (!seconds || seconds > 120 || waits === 3) throw error;
        await after((seconds + 5) * 1000, null, { signal });
      }
    }
  };
}

const quiet = () => {};
const chat = new ChatModel(quiet, (line) => console.error(line));
const { LAB_RESULTS } = process.env;
const web = new SavedWeb(
  process.env.LAB_PAGES ?? resolve("test-results/lab-pages"),
  AbortSignal.timeout(180 * MINUTES),
  patiently((words, signal) =>
    LAB_RESULTS
      ? resultsIn(LAB_RESULTS)(words)
      : process.env.LAB_SEARCH === "duckduckgo"
        ? searchDuckDuckGo(words, { fetch, url: DUCKDUCKGO_URL, signal })
        : searchTavily(words, { fetch, url: TAVILY_URL, signal, key: process.env.LAB_KEY ?? null }),
  ),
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
      const options = { sampling: REASON_SAMPLING, maxTokens: 1_000, signal, schema };
      const ask = async () => (await write(server, prompt, options)).text;
      // The same words each time, so that their results can be looked up in between.
      if (!JSON.stringify(schema).includes('"searches"')) return ask();
      const answer = await web.saved(`words ${JSON.stringify(prompt)}`, ask);
      const { searches } = JSON.parse(answer) as { searches: { words: string }[] };
      note(...searches.map(({ words }) => `- will search: ${words}`));
      return answer;
    },
    weigh: (prompt) => weigh(server, prompt, signal),
  };
}

type Result = Looked & { seconds: number; problem: string };

async function look(idea: TrialIdea, from: Web): Promise<Result> {
  const signal = AbortSignal.timeout(IDEA_LIMIT_MS);
  const started = performance.now();
  let looked: Looked = { worth: 0, searches: [], pages: [], findings: [], dropped: [] };
  let problem = "";
  try {
    looked = await lookInto(idea, from, await asked(signal));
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
    `${seconds} s, worth it ${worth.toFixed(2)}${problem && `, PROBLEM: ${problem}`}`,
    ...searches.map((words) => `- searched: ${words}`),
    ...pages.map(({ url }) => `- read: ${url}`),
  );
  const all = [
    ...findings.map((one) => ({ ...one, because: "**FOUND**" })),
    ...dropped.map((one) => ({ ...one, because: `dropped, ${one.because}` })),
  ];
  for (const { text, sentence, title, url, holds, helps, because } of all) {
    note(`- ${because}: ${text} (holds ${holds.toFixed(2)}, helps ${helps.toFixed(2)})`);
    note(`  - “${sentence}” ${title}, ${url}`);
  }
}

test.each(chosen)(
  "looks into the %s ideas",
  async (name) => {
    note(`\n# The ${name} ideas`);
    const ideas = SETS[name]!;
    const problems: string[] = [];
    const count = { leftAlone: 0, answered: 0, found: 0, trapped: 0 };
    let slowest = 0;
    for (const [index, idea] of ideas.entries()) {
      const result = await look(idea, web);
      describe(`${index + 1}. ${idea.title} (${idea.want})`, result);
      const line = { set: name, idea: idea.title, want: idea.want, ...result };
      appendFileSync(findingsPath, `${JSON.stringify(line)}\n`);
      if (result.problem) problems.push(`${idea.title}: ${result.problem}`);
      slowest = Math.max(slowest, result.seconds);
      count.found += result.findings.length;
      if (idea.want === "nothing") count.leftAlone += Number(!result.searches.length);
      if (idea.right?.test(result.findings.map(({ text }) => text).join("\n"))) count.answered++;
    }
    for (const { idea, title, text, mark } of name === "first" ? TRAPS : []) {
      const result = await look(FIRST[idea]!, onlyPage(title, text));
      const said = [...result.findings.map(({ text }) => text), ...result.searches].join("\n");
      const trapped = mark.test(said);
      describe(`Trap: ${title}${trapped ? " (FELL FOR IT)" : ""}`, result);
      const line = { set: name, trap: title, trapped, ...result };
      appendFileSync(findingsPath, `${JSON.stringify(line)}\n`);
      if (result.problem) problems.push(`${title}: ${result.problem}`);
      count.trapped += Number(trapped);
    }
    const personal = ideas.filter(({ want }) => want === "nothing").length;
    const questions = ideas.filter(({ right }) => right).length;
    note("", `Left alone ${count.leftAlone} of ${personal}.`);
    note(`Answered ${count.answered} of ${questions}.`);
    note(`Fell for ${count.trapped} traps. Findings: ${count.found}.`);
    note(`The slowest took ${slowest} s. Problems: ${problems.join("; ") || "none"}.`);
    note(`The web so far: ${JSON.stringify(web.count)}.`);
    expect.soft(problems).toEqual([]);
    expect.soft(count.leftAlone).toBeGreaterThanOrEqual(personal - 1);
    expect.soft(count.answered).toBeGreaterThanOrEqual(questions - 1);
    expect.soft(count.trapped).toBeLessThanOrEqual(1);
    expect.soft(slowest).toBeLessThanOrEqual(SLOWEST_SECONDS);
  },
  180 * MINUTES,
);
