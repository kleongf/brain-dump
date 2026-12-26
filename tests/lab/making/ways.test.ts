import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { BOLD_SAMPLING, MAX_PLAN_TOKENS, REASON_SAMPLING } from "../../../src/main/config";
import { type PromptMessage, write } from "../../../src/main/llm";
import { runCommand } from "../../../src/main/make/run";
import { vote } from "../../../src/main/make/vote";
import { makePlan, withoutFence } from "../../../src/main/make/steps";
import { ChatModel } from "../../../src/main/models";
import { FIRST, type Task } from "./made-up";

/**
 * Which way of writing a small program gets the most right? Only the ideas with
 * one answer count. LAB_REPORT says where to write what came of it.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-ways.md");
const python = process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python");
const TASKS = FIRST.filter(({ right }) => right);
const MINUTES = 60_000;
const chat = new ChatModel(
  () => {},
  (line) => console.error(line),
);
const folder = mkdtempSync(join(tmpdir(), "lab-ways-"));
const note = (...lines: string[]) => appendFileSync(path, `${lines.join("\n")}\n`);
beforeAll(async () => {
  writeFileSync(path, "");
  chat.start({ python, scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python") });
  await chat.ready();
}, 5 * MINUTES);
afterAll(async () => {
  chat.stop();
  await rm(folder, { recursive: true, force: true });
});

const signal = new AbortController().signal;
const ask = async (system: string, content: string, maxTokens: number, bold = false) => {
  const messages: PromptMessage[] = [
    { role: "system", content: system },
    { role: "user", content },
  ];
  const sampling = bold ? BOLD_SAMPLING : REASON_SAMPLING;
  return write(await chat.server(signal), messages, { sampling, maxTokens, signal });
};
const show = ({ title, notes, wish }: Task) =>
  `The idea: ${[title, ...notes].join(" · ")}${wish && `\nWhat they want: ${wish}`}`;

const PROGRAM = `You write one short Python program that answers what a person wants to know, from one idea in their notes. Answer with the program only, between \`\`\` marks.
- First come comments, each line of them beginning with #: what the person wants to know, and for each number what exactly it belongs to and its unit.
- Then each number of the idea becomes a variable whose name says its unit, such as length_m or price_eur_per_kg. Convert units in lines of their own, such as speed_bit_per_s = speed_kbit_per_s * 1000.
- Then the calculation, one step in each line. Before you round a number up or down, use round(number, 6). Import what you use. Let Python calculate, and never write down a number that you worked out yourself.
- Use only Python's own library, and no input().
- The last line prints one sentence that answers the question, with the numbers that matter and their units.`;
let runs = 0;
async function result(content: string, bold: boolean): Promise<string> {
  let error = "";
  // In the app, too, a program that fails is written again.
  for (let turn = 0; turn < 2; turn++) {
    const { text } = await ask(PROGRAM, `${content}${error}`, 1_500, bold || turn > 0);
    const program = withoutFence(text);
    const place = join(folder, String(runs++));
    mkdirSync(place);
    writeFileSync(join(place, "a.py"), program);
    const options = { signal, python, internet: false, unprotected: process.platform !== "darwin" };
    const { output, exitCode } = await runCommand("python3 a.py", place, options);
    if (exitCode === 0 && output) return output;
    note(`  (failed: ${output.trim().split("\n").at(-1)})`);
    error = `\n\nThis program failed:\n${program}\n${output.slice(-600)}\nWrite it again without the mistake.`;
  }
  return "";
}

const WORDS = `You get one idea from a person's notes. Work out what the person wants to know. First say in one sentence what the question is. Then go step by step, with one short calculation in each line and its units, and say for each number what it belongs to. At last, write "Answer:" and one sentence that answers the question, with the numbers that matter and their units.`;
const inWords = async (task: Task, bold: boolean) => (await ask(WORDS, show(task), 900, bold)).text;
const withRule = async (task: Task, rule: string, bold: boolean) =>
  result(`${show(task)}\n\nHow to do it:\n${rule}`, bold);

/** Several tries for each idea, each on its own, to try other ways of voting on them later. */
const TRIES = 5;
const WAYS: Record<string, (task: Task, bold: boolean) => Promise<string>> = {
  "in words": async (task, bold) => (await inWords(task, bold)).split("Answer:").at(-1)!.trim(),
  "a program after the words": async (task, bold) =>
    withRule(task, (await inWords(task, bold)).split("Answer:")[0]!, bold),
  "a program after the plan of the app": async (task, bold) => {
    const unused = () => Promise.reject(new Error("Not needed."));
    const idea = { idea: { ...task, about: null }, wish: task.wish, found: [], given: [] };
    const plan = async (messages: PromptMessage[]) => {
      const sampling = bold ? BOLD_SAMPLING : REASON_SAMPLING;
      const options = { sampling, maxTokens: MAX_PLAN_TOKENS, signal };
      return (await write(await chat.server(signal), messages, options)).text;
    };
    const parts = { write: unused, weigh: unused, writeFile: unused, plan };
    return withRule(task, await makePlan(idea, false, [], parts), bold);
  },
};

/** All outputs, for the ways that mix what came of several. */
const all = new Map<string, Map<Task, string[]>>();

function judge(name: string, outputsOf: (task: Task) => string[]): void {
  note(`\n# ${name}`);
  let [alone, voted, sure, wrongly] = [0, 0, 0, 0];
  for (const task of TASKS) {
    const outputs = outputsOf(task);
    const isRight = (output: string) => task.right!.test(output);
    const votes = vote(outputs, show(task));
    const won = votes !== null && isRight(outputs[votes.same[0]!]!);
    alone += outputs.filter(isRight).length / outputs.length;
    voted += Number(won);
    const isSure = (votes?.same.length ?? 0) * 2 > outputs.length;
    sure += Number(isSure);
    wrongly += Number(isSure && !won);
    note(
      `- ${won ? "right" : "WRONG"}: ${task.title}: ${votes?.same.map((one) => one + 1).join(", ")} agree`,
      ...outputs.map(
        (one) => `  - ${isRight(one) ? "right" : "WRONG"}: ${one.replaceAll("\n", " / ")}`,
      ),
    );
  }
  note(
    `One alone ${alone.toFixed(1)}, voted ${voted} of ${TASKS.length}. Most agreed on ${sure}, and ${wrongly} of these were wrong.`,
  );
}

test.each(Object.keys(WAYS))(
  "%s",
  async (name) => {
    const started = performance.now();
    const outputs = new Map<Task, string[]>();
    for (const task of TASKS) {
      const own: string[] = [];
      for (let turn = 0; turn < TRIES; turn++) own.push(await WAYS[name]!(task, turn > 0));
      outputs.set(task, own);
    }
    all.set(name, outputs);
    judge(name, (task) => outputs.get(task)!);
    const seconds = (performance.now() - started) / 1000 / TASKS.length / TRIES;
    note(`${seconds.toFixed(1)} s for each try.`);
    expect(outputs.size).toBe(TASKS.length);
  },
  90 * MINUTES,
);

test("words and programs together", () => {
  judge("words and programs together", (task) => [
    ...all.get("in words")!.get(task)!.slice(0, 3),
    ...all.get("a program after the plan of the app")!.get(task)!.slice(0, 3),
  ]);
});
