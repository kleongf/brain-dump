import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { BOLD_SAMPLING, REASON_SAMPLING } from "../../../src/main/config";
import { type PromptMessage, write } from "../../../src/main/llm";
import { runCommand } from "../../../src/main/make/run";
import { withoutFence } from "../../../src/main/make/steps";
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
const ask = async (
  system: string,
  content: string,
  maxTokens: number,
  bold = false,
  thinks = false,
) => {
  const messages: PromptMessage[] = [
    { role: "system", content: system },
    { role: "user", content },
  ];
  const sampling = bold ? BOLD_SAMPLING : REASON_SAMPLING;
  return write(await chat.server(signal), messages, { sampling, maxTokens, signal, thinks });
};
const show = ({ title, notes, wish }: Task) =>
  `The idea: ${[title, ...notes].join(" · ")}${wish && `\nWhat they want: ${wish}`}`;

const PROGRAM = `You write one short Python program that answers what a person wants to know, from one idea in their notes. Answer with the program only, between \`\`\` marks.
- First come comments, each line of them beginning with #: what the person wants to know, and for each number what exactly it belongs to and its unit.
- Then each number of the idea becomes a variable whose name says its unit, such as length_m or price_eur_per_kg. Convert units in lines of their own, such as speed_bit_per_s = speed_kbit_per_s * 1000.
- Then the calculation, one step in each line. Let Python calculate, and never write down a number that you worked out yourself.
- Use only Python's own library, and no input().
- The last line prints one sentence that answers the question, with the numbers that matter and their units.`;
const RULE = `You get one idea from a person's notes. Somebody will write a program for it. Answer in at most 8 short lines, and do not calculate anything:
- Question: what the person wants to know, in one sentence.
- Numbers: each number with its unit and with what exactly it belongs to.
- Rule: how to get from these numbers to the answer, in words. Think about who or what counts how often, and which units have to be converted.`;
const THINK = `You get one idea from a person's notes. Work out the answer to what the person wants to know. Think step by step, check units, and do not repeat yourself. Then say in at most 8 short lines how to calculate it.`;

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
/** The numbers in it, a little rounded, to compare two outputs. */
const numbersOf = (output: string) =>
  [...output.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map(([number]) =>
    Number(Number(number).toPrecision(3)),
  );
/** The output whose numbers come up in most of the others. */
function mostAgreed(outputs: string[]): string {
  const all = outputs.map((output) => new Set(numbersOf(output.split("\n").at(-1)!)));
  const votes = (index: number) => {
    const own = [...all[index]!];
    if (!own.length) return -1;
    return (
      own.reduce((sum, number) => sum + all.filter((one) => one.has(number)).length, 0) / own.length
    );
  };
  const best = outputs.map((_, index) => votes(index));
  return outputs[best.indexOf(Math.max(...best))]!;
}
const several = async (content: string, many: number) => {
  const outputs: string[] = [];
  for (let turn = 0; turn < many; turn++) outputs.push(await result(content, turn > 0));
  note(...outputs.map((output) => `  - ${output.replaceAll("\n", " / ") || "failed"}`));
  return mostAgreed(outputs);
};

const WAYS: Record<string, (task: Task) => Promise<string>> = {
  "program at once": (task) => result(show(task), false),
  "rule first": async (task) => {
    const { text } = await ask(RULE, show(task), 500);
    return result(`${show(task)}\n\nHow to do it:\n${text}`, false);
  },
  "most of 5": (task) => several(show(task), 5),
  "rule first, most of 5": async (task) => {
    const { text } = await ask(RULE, show(task), 500);
    return several(`${show(task)}\n\nHow to do it:\n${text}`, 5);
  },
  "thinks for a while": async (task) => {
    const { text, thoughts, cutOff } = await ask(THINK, show(task), 2_500, true, true);
    note(`  (${thoughts.length} characters of thoughts${cutOff ? ", cut off" : ""})`);
    return result(
      `${show(task)}\n\nSomebody thought about it:\n${text || thoughts.slice(-5_000)}`,
      false,
    );
  },
};

test.each(Object.keys(WAYS))(
  "%s",
  async (name) => {
    note(`\n# ${name}`);
    const started = performance.now();
    let right = 0;
    for (const task of TASKS) {
      const output = await WAYS[name]!(task);
      const isRight = task.right!.test(output);
      right += Number(isRight);
      note(`- ${isRight ? "right" : "WRONG"}: ${task.title}: ${output.replaceAll("\n", " / ")}`);
    }
    const seconds = (performance.now() - started) / 1000 / TASKS.length;
    note(`Right ${right} of ${TASKS.length}, ${seconds.toFixed(0)} s each.`);
    expect(right).toBeGreaterThan(0);
  },
  60 * MINUTES,
);
