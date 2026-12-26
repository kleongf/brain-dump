import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Job } from "../../../src/shared/types";
import {
  BOLD_SAMPLING,
  MAX_FILE_TOKENS,
  MAX_LOOK_TOKENS,
  MAX_PLAN_TOKENS,
  REASON_SAMPLING,
} from "../../../src/main/config";
import { BrainStore } from "../../../src/main/db";
import { type PromptMessage, weigh, write, type WriteOptions } from "../../../src/main/llm";
import { runCommand } from "../../../src/main/make/run";
import { isWorthMaking, type Maker as Model } from "../../../src/main/make/steps";
import { Maker } from "../../../src/main/maker";
import { ChatModel } from "../../../src/main/models";
import { FIRST, NOT_WORTH_IT, SECOND, type Task } from "./made-up";

/**
 * Does the app make something for an idea without help, in Auto?
 *
 *   LAB_IDEAS   "first", which the prompts were written with, or "second",
 *               which they were not. Both if it is not set
 *   LAB_REPORT  where to write what came of it, to be read
 *
 * The goal is that at least 8 of 10 get to the end without asking. Whether
 * something is right is measured where there is one answer.
 */
const SETS: Record<string, Task[]> = { first: FIRST, second: SECOND };
const chosen = (process.env.LAB_IDEAS ?? "first,second").split(",");
const path = process.env.LAB_REPORT ?? resolve("lab-making.md");
const python = process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python");
const MINUTES = 60_000;

const chat = new ChatModel(
  () => {},
  (line) => console.error(line),
);
const folder = mkdtempSync(join(tmpdir(), "lab-making-"));
const note = (...lines: string[]) => appendFileSync(path, `${lines.join("\n")}\n`);

/** LAB_THINKS=1 lets the model think before it plans, as long as it likes. */
const thinks = process.env.LAB_THINKS === "1";
const model = (signal: AbortSignal): Model => {
  const ask = async (prompt: PromptMessage[], options: Omit<WriteOptions, "signal">) =>
    (await write(await chat.server(signal), prompt, { ...options, signal })).text;
  return {
    write: (prompt, schema) =>
      ask(prompt, { sampling: REASON_SAMPLING, maxTokens: MAX_LOOK_TOKENS, schema }),
    plan: async (prompt) => {
      const short = { sampling: REASON_SAMPLING, maxTokens: MAX_PLAN_TOKENS };
      if (!thinks) return ask(prompt, short);
      const long = { sampling: BOLD_SAMPLING, maxTokens: 5_000, thinks };
      return (await ask(prompt, long)) || (await ask(prompt, short));
    },
    writeFile: (prompt, again) =>
      ask(prompt, {
        sampling: again ? BOLD_SAMPLING : REASON_SAMPLING,
        maxTokens: MAX_FILE_TOKENS,
      }),
    weigh: async (prompt) => weigh(await chat.server(signal), prompt, signal),
  };
};

beforeAll(async () => {
  writeFileSync(path, "");
  chat.start({ python, scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python") });
  await chat.ready();
}, 5 * MINUTES);
afterAll(async () => {
  chat.stop();
  await rm(folder, { recursive: true, force: true });
});

/** The app itself, without its window. */
async function make({ title, notes, wish }: Task): Promise<{ job: Job; result: string }> {
  const store = new BrainStore(":memory:");
  const { id: entryId } = store.addEntry("dump", null, title);
  const idea = { key: "a", kind: "idea" as const, title, notes, due: null, about: null };
  store.applyDump(entryId, [{ ...idea, passages: [], vector: null, sameAs: null, links: [] }]);
  const [node] = store.getGraph(null).nodes;
  return new Promise((done) => {
    const maker = new Maker({
      byItself: true,
      store,
      folder,
      model,
      run: (command, place, signal) =>
        runCommand(command, place, {
          signal,
          python,
          unprotected: process.platform !== "darwin",
        }),
      toTrash: () => Promise.resolve(),
      onMaking: () => {
        const [job] = store.listJobs(null);
        if (!job || job.status === "waiting" || job.status === "working") return;
        const made = job.madeId ? store.getNode(job.madeId) : null;
        const result = made ? `${made.title}: ${made.notes[0]?.text}` : "";
        maker.close();
        done({ job, result });
      },
      onGraph: () => {},
      log: (line) => note(line),
    });
    maker.set(null, { auto: true });
    maker.make(node!.id, wish);
  });
}

test.each(chosen)(
  "makes something for the %s ideas",
  async (name) => {
    note(`\n# The ${name} ideas`);
    const count = { finished: 0, asked: 0, right: 0, wrong: [] as string[] };
    let slowest = 0;
    for (const task of SETS[name]!) {
      const started = performance.now();
      const { job, result } = await make(task);
      const seconds = Math.round((performance.now() - started) / 1000);
      slowest = Math.max(slowest, seconds);
      const outputs = job.steps.flatMap((step) => (step.do === "run" ? [step.output] : []));
      const isRight = task.right?.test(`${result}\n${outputs.at(-1)}`) ?? null;
      if (job.status === "done") count.finished++;
      if (job.status === "asking") count.asked++;
      if (isRight) count.right++;
      if (isRight === false) count.wrong.push(task.title);
      note(
        `\n## ${task.title}`,
        `${task.notes.join(" · ")}${task.wish && ` (${task.wish})`}`,
        `${job.status}, ${job.steps.length} steps, ${seconds} s${isRight === null ? "" : isRight ? ", right" : ", WRONG"}`,
        `**${result || job.error}**`,
      );
      for (const step of job.steps) {
        if (step.do === "plan") note("- plan", step.text);
        else if (step.do === "write") note(`- wrote ${step.file}`, "```", step.text, "```");
        else {
          note(`- ran \`${step.command}\` (exit code ${step.exitCode})`);
          if (step.flag) note(`  asks: ${step.flag.reason}`);
          note("```", step.output, "```");
        }
      }
    }
    const { length } = SETS[name]!;
    const known = SETS[name]!.filter(({ right }) => right).length;
    note(
      "",
      `Finished ${count.finished} of ${length} without asking. ${count.asked} asked.`,
      `Right ${count.right} of ${known}. Not: ${count.wrong.join("; ") || "none"}.`,
      `The slowest took ${slowest} s.`,
    );
    expect.soft(count.finished).toBeGreaterThanOrEqual(0.8 * length);
    expect.soft(count.right).toBeGreaterThanOrEqual(0.7 * known);
  },
  120 * MINUTES,
);

test(
  "tells what is worth it",
  async () => {
    const asked = model(AbortSignal.timeout(10 * MINUTES));
    const isWorth = (title: string, notes: string[] = []) =>
      isWorthMaking({ title, notes, about: null }, asked);
    note("\n# Worth it by itself");
    let right = 0;
    for (const { title, notes } of [...FIRST, ...SECOND]) {
      const worth = await isWorth(title, notes);
      right += Number(worth);
      note(`- ${worth ? "yes" : "NO"}: ${title}`);
    }
    let wrong = 0;
    for (const title of NOT_WORTH_IT) {
      const worth = await isWorth(title);
      wrong += Number(worth);
      note(`- ${worth ? "YES" : "no"}: ${title}`);
    }
    note(
      `Yes for ${right} of 20 that are, and for ${wrong} of ${NOT_WORTH_IT.length} that are not.`,
    );
    expect.soft(right).toBeGreaterThanOrEqual(12);
    expect.soft(wrong).toBeLessThanOrEqual(1);
  },
  10 * MINUTES,
);
