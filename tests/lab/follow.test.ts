import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Brain } from "../../src/main/brain";
import { MAX_MEANT_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import {
  leans as goesOn,
  leansPrompts,
  meantPrompt,
  meantSchema,
  readMeant,
  readTalk,
  type Turn,
} from "../../src/main/graph/follow";
import { yesOf } from "../../src/main/graph/link";
import { weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { namedIn, renumber } from "../../src/shared/mentions";
import type { Entry } from "../../src/shared/types";
import { type LabIdea, SPACES } from "./ideas";
import { FIRST, type LabTalk, SECOND } from "./talks";

/**
 * Does the app understand a question that goes on from the last answers?
 *
 *   LAB_TALKS   "first", which the prompts were written with, or "second",
 *               which they were not. Both if it is not set
 *   LAB_REPORT  where to write what it understood and answered, to be read
 */
const SETS: Record<string, LabTalk[]> = { first: FIRST, second: SECOND };
const TALKS = (process.env.LAB_TALKS ?? "first,second").split(",").flatMap((name) => SETS[name]!);
const path = process.env.LAB_REPORT ?? resolve("lab-follow.md");
/** In percent. A question that was complete already is seldom harmed when the app takes it for one that goes on. */
const LIMITS = { goesOn: 90, alone: 80, pointsAt: 80, says: 85 };

const report: string[] = [];
const quiet = () => {};
const signal = new AbortController().signal;
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const store = new BrainStore(":memory:");
let onDone: (entry: Entry) => void = quiet;
const brain = new Brain(
  store,
  {
    chat: (signal) => chat.server(signal),
    meaning: (texts, as) => meaning.read(texts, as),
    meaningReady: () => meaning.state.state === "ready",
  },
  {
    onEntry: (entry) => {
      if (entry.status === "done" || entry.status === "error") onDone(entry);
    },
    onGraph: quiet,
    onSorted: quiet,
    log: (line) => report.push(line),
  },
);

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
  brain.close();
  chat.stop();
  meaning.stop();
  store.close();
  writeFileSync(path, `${report.join("\n")}\n`);
});

/** As the app keeps them: an answer names ideas by their place among those that were found. */
function turnsOf<T extends { title: string }>(
  { space, said }: LabTalk,
  inSpace: (idea: LabIdea) => T,
): Turn<T>[] {
  const { ideas } = SPACES[space]!;
  return said.map(([question, answer]) => {
    // In another order than the answer has them, as they mostly are.
    const numbers = namedIn(answer, ideas.length).sort((a, b) => a - b);
    return {
      question,
      answer: renumber(answer, (number) => numbers.indexOf(number) + 1),
      found: numbers.map((number) => inSpace(ideas.find(({ id }) => id === String(number))!)),
    };
  });
}

const part = (some: number, all: number) => Math.round((some / all) * 100);

test("a question that goes on is understood", { timeout: 1_800_000 }, async () => {
  const count = { goesOn: 0, seen: 0, alone: 0, left: 0, points: 0, right: 0, says: 0, said: 0 };
  let others = 0;
  let slowest = 0;
  const server = await chat.server(signal);
  report.push("# What it understood", "");
  for (const talk of TALKS) {
    const known = readTalk(turnsOf(talk, (idea) => ({ ...idea, about: idea.about ?? null })));
    report.push(`## ${talk.said.map(([question]) => question).join(" / ")}`, "");
    for (const { now, leans, ideas, says } of talk.then) {
      const start = performance.now();
      const yes = await Promise.all(
        leansPrompts(known, now).map(async (prompt) => yesOf(await weigh(server, prompt, signal))),
      );
      const { text } = await write(server, meantPrompt(known, now), {
        sampling: REASON_SAMPLING,
        maxTokens: MAX_MEANT_TOKENS,
        schema: meantSchema(known),
        signal,
      });
      slowest = Math.max(slowest, performance.now() - start);
      const meant = readMeant(text, known, now);
      const at = meant.ideas.map(({ id }) => Number(id));
      const wrong: string[] = [];
      if (leans) {
        count.goesOn++;
        if (goesOn(yes)) count.seen++;
        else wrong.push("taken as a new question");
        if (ideas) {
          count.points++;
          if (ideas.every((id) => at.includes(id))) count.right++;
          else wrong.push(`should point at ${ideas.join(", ")}`);
          others += at.filter((id) => !ideas.includes(id)).length;
        }
        if (says) {
          count.says++;
          if (says.test(meant.question)) count.said++;
          else wrong.push(`should say ${says.source}`);
        }
      } else {
        count.alone++;
        if (!goesOn(yes)) count.left++;
        else wrong.push("can be understood alone");
      }
      const mark = wrong.length ? `**${wrong.join("; ")}**` : "";
      report.push(
        `- ${now} → ${yes.map((one) => one.toFixed(2)).join(" ")}, ${meant.wants} [${at.join(", ")}] ${meant.question} ${mark}`,
      );
    }
    report.push("");
  }
  const result = {
    goesOn: part(count.seen, count.goesOn),
    alone: part(count.left, count.alone),
    pointsAt: part(count.right, count.points),
    says: part(count.said, count.says),
  };
  const line = `${JSON.stringify(result)}, ${others} ideas too many, at most ${(slowest / 1000).toFixed(1)} s`;
  report.push(line, "");
  console.log(line);
  for (const [name, limit] of Object.entries(LIMITS)) {
    expect.soft(result[name as keyof typeof LIMITS], name).toBeGreaterThanOrEqual(limit);
  }
});

/** For a person to read. */
test("and it is answered", { timeout: 1_800_000 }, async () => {
  report.push("# What it answered", "");
  let slowest = 0;
  for (const talk of TALKS) {
    const { id: space } = store.createSpace(String(talk.space));
    const dump = store.addEntry("dump", space, "What was in ideas.ts.");
    const { ideas } = SPACES[talk.space]!;
    const plan = ideas.map(({ id, title, notes, about }): PlannedIdea => {
      const more = { due: null, passages: [], vector: null, sameAs: null, links: [] };
      return { key: id, kind: "idea", title, notes, about: about ?? null, ...more };
    });
    store.saveEntry({ ...dump, status: "done", result: store.applyDump(dump.id, plan) });
    // They come back in the order in which they went in.
    const ids = new Map(store.getGraph(space).nodes.map(({ id }, at) => [ideas[at]!.id, id]));
    await brain.catchUp();
    for (const { question, answer, found } of turnsOf(talk, ({ id, title }) => ({ id, title }))) {
      const entry = store.addEntry("question", space, question);
      const places = found.map((idea) => ids.get(idea!.id)!);
      store.saveEntry({ ...entry, status: "done", answer, found: places });
      report.push(`> ${question}`, ">", ...answer.split("\n").map((line) => `> ${line}`), "");
    }
    for (const { now } of talk.then) {
      const start = performance.now();
      const done = await new Promise<Entry>((resolve) => {
        onDone = resolve;
        brain.ask(space, now);
      });
      slowest = Math.max(slowest, performance.now() - start);
      expect.soft(done.status, now).toBe("done");
      const titles = store.getNodes(done.found).map(({ title }) => title);
      report.push(`**${now}**`, "", done.answer, "", `Found: ${titles.join(" · ")}`, "");
      // The next one goes on from the same answers.
      store.saveEntry({ ...done, answer: "" });
    }
  }
  const line = `At most ${(slowest / 1000).toFixed(1)} s for an answer`;
  report.push(line);
  console.log(line);
});
