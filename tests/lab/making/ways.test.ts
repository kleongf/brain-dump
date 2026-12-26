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
const RULE = `You get one idea from a person's notes. Somebody will write a program for it. Answer in at most 8 short lines, and do not calculate anything:
- Question: what the person wants to know, in one sentence.
- Numbers: each number with its unit and with what exactly it belongs to.
- Rule: how to get from these numbers to the answer, in words. Think about who or what counts how often, and which units have to be converted.`;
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

/** Eight tries for each idea, each with a rule of its own, to try other ways of voting on them later. */
const TRIES = 8;
const RULES: Record<string, (task: Task, bold: boolean) => Promise<string>> = {
  "short rule": async (task, bold) => (await ask(RULE, show(task), 500, bold)).text,
  "plan of the app": (task, bold) =>
    makePlan({ idea: { ...task, about: null }, wish: task.wish, found: [], given: [] }, false, [], {
      write: () => Promise.reject(new Error("Not needed.")),
      weigh: () => Promise.reject(new Error("Not needed.")),
      writeFile: () => Promise.reject(new Error("Not needed.")),
      plan: async (messages) => {
        const sampling = bold ? BOLD_SAMPLING : REASON_SAMPLING;
        const options = { sampling, maxTokens: MAX_PLAN_TOKENS, signal };
        return (await write(await chat.server(signal), messages, options)).text;
      },
    }),
};

test.each(Object.keys(RULES))(
  "%s",
  async (name) => {
    note(`\n# ${name}`);
    const started = performance.now();
    let [alone, voted] = [0, 0];
    for (const task of TASKS) {
      const outputs: string[] = [];
      for (let turn = 0; turn < TRIES; turn++) {
        const rule = await RULES[name]!(task, turn > 0);
        outputs.push(await result(`${show(task)}\n\nHow to do it:\n${rule}`, turn > 0));
      }
      const isRight = (output: string) => task.right!.test(output);
      const votes = vote(outputs, show(task));
      alone += outputs.filter(isRight).length / TRIES;
      voted += Number(votes !== null && isRight(outputs[votes.winner]!));
      note(
        `- ${task.title}: ${votes?.same} agree on ${(votes?.winner ?? -1) + 1}`,
        ...outputs.map(
          (one) => `  - ${isRight(one) ? "right" : "WRONG"}: ${one.replaceAll("\n", " / ")}`,
        ),
      );
    }
    const seconds = (performance.now() - started) / 1000 / TASKS.length;
    note(
      `One alone ${alone.toFixed(1)}, voted ${voted} of ${TASKS.length}, ${seconds.toFixed(0)} s each.`,
    );
    expect(voted).toBeGreaterThan(0);
  },
  60 * MINUTES,
);
