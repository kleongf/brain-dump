import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GRAPH_SAMPLING, MAX_IDEA_TOKENS } from "../../src/main/config";
import { findIdeas, type Sorter } from "../../src/main/graph/ideas";
import { yesOf } from "../../src/main/graph/link";
import { missed } from "../../src/main/graph/missed";
import { cutSentences, type Sentence } from "../../src/main/graph/sentences";
import { cutParts, type Found, type Idea, readIdeas } from "../../src/main/graph/split";
import { todoPrompt } from "../../src/main/graph/todo";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel } from "../../src/main/models";
import type { GraphNode } from "../../src/shared/types";
import { DUMPS } from "../trial/dumps";
import { madeUp, match, part } from "../trial/score";
import { FRESH } from "./more-dumps";
import { Recording } from "./recording";
import { VARIANTS } from "./split-variants";

/**
 * Does the real model find the ideas in a dump that a person would? Tries
 * other prompts beside the app's own, and writes all that came of it to
 * LAB_REPORT, to be read.
 *
 * LAB_VARIANTS: only these prompts
 * LAB_SETS: only these dumps, such as "long"
 * LAB_RUNS: how often, because the model answers a little differently each time
 * LAB_ANSWERS: a file that keeps all answers
 * LAB_REPLAY=1: take them from there, without the model
 */
const path = process.env.LAB_REPORT ?? resolve("lab-split.md");
/** In percent, and a little worse than when the prompts were chosen. */
const LIMITS = { found: 84, todosFound: 60, otherTodos: 10 };
const runs = Number(process.env.LAB_RUNS ?? 1);
const answers = new Recording(process.env.LAB_ANSWERS, process.env.LAB_REPLAY === "1");

const chat = new ChatModel(
  () => {},
  () => {},
);
const signal = new AbortController().signal;

beforeAll(async () => {
  if (answers.replay) return;
  chat.start({
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  });
  await chat.ready();
}, 300_000);
afterAll(() => chat.stop());

/** What `match` wants to see. */
const asNode = ({ title, notes, kind }: Idea, index: number) =>
  ({
    id: String(index),
    title,
    kind,
    notes: notes.map((text, id) => ({ id: String(id), text })),
  }) as unknown as GraphNode;

/** A Friday, as good as any other day. */
const NOW = new Date("2026-12-25T10:00:00");

/** All of them in one go, 20 minutes of talking. What belongs together is far
 * apart, and with another `step`, other things are next to each other. */
const inOneGo = (step: number) => {
  const all = [...DUMPS, ...FRESH];
  const mixed = all.map((_, index) => all[(index * step) % all.length]!);
  return {
    text: mixed.map(({ text }) => text).join("\n\n"),
    ideas: mixed.flatMap(({ ideas }) => ideas),
  };
};
const SETS = {
  trial: DUMPS,
  fresh: FRESH,
  // These steps share no divisor with the 44 dumps, so each order has all of them.
  long: [5, 13, 21].map(inOneGo),
};

const sets = process.env.LAB_SETS?.split(",") ?? Object.keys(SETS);

test("ideas are those that a person would find", { timeout: 60 * 60_000 }, async () => {
  const chosen = process.env.LAB_VARIANTS?.split(",") ?? ["app"];
  const table: string[] = [];
  const report: string[] = [];
  /** How likely each idea is to be a todo, to choose TODO_LIKELY by. */
  const checked: string[] = [];
  for (const name of chosen) {
    const { prompt: change, partTokens } = VARIANTS[name]!;
    let run = 0;
    let all: Sentence[] = [];
    const howLikely = (prompt: PromptMessage[]) =>
      answers.get(prompt, async () =>
        yesOf(await weigh(await chat.server(signal), prompt, signal)),
      );
    const model: Sorter = {
      write: async (prompt, schema) => {
        const messages = change(prompt);
        const options = { sampling: GRAPH_SAMPLING, maxTokens: MAX_IDEA_TOKENS, signal, schema };
        const { text } = await answers.get({ run, messages }, async () =>
          write(await chat.server(signal), messages, options),
        );
        const found = readIdeas(text, all, cutParts(all, 1e9)[0]!, NOW) ?? [];
        for (const idea of found) {
          const likely = await howLikely(todoPrompt(idea, all));
          checked.push(`${likely.toFixed(2)} ${idea.kind}: ${idea.title}`);
        }
        return text;
      },
      howLikely,
    };
    for (const [set, dumps] of Object.entries(SETS).filter(([set]) => sets.includes(set))) {
      const count = {
        dumps: 0,
        wanted: 0,
        found: 0,
        made: 0,
        todos: 0,
        todosFound: 0,
        otherTodos: 0,
      };
      let [lost, invented, seconds] = [0, 0, 0];
      report.push(`\n# ${name}, ${set}`);
      for (const { text, ideas: wanted } of Array.from({ length: runs }, () => dumps).flat()) {
        run = Math.floor(count.dumps++ / dumps.length);
        all = cutSentences(text);
        const started = Date.now();
        const ideas = await findIdeas(text, NOW, model, (line) => report.push(line), partTokens);
        seconds += (Date.now() - started) / 1000;
        report.push(`\n> ${text}\n`);
        report.push(...checked.splice(0).map((line) => `- CHECKED ${line}`));
        const nodes = ideas.map(asNode);
        const found = match(wanted, nodes);
        for (const { title, kind, due, notes } of ideas) {
          report.push(`- **${title}** · ${kind}${due ? ` · ${due}` : ""}`);
          for (const note of notes) report.push(`  - ${note}`);
          invented += notes.filter((note) => madeUp(note, text).length > 1).length;
        }
        for (const { id } of wanted) if (!found.has(id)) report.push(`- MISSED: ${id}`);
        const whole = cutParts(all, 1e9)[0]!;
        const gone = missed(whole, ideas as Found[]);
        for (const at of gone) report.push(`- LOST: ${whole.sentences[at - 1]!.text}`);
        lost += gone.length;
        count.wanted += wanted.length;
        count.found += found.size;
        count.made += ideas.length;
        const todos = wanted.filter(({ kind }) => kind === "todo");
        const right = todos.filter(({ id }) => found.get(id)?.kind === "todo").length;
        count.todos += todos.length;
        count.todosFound += right;
        count.otherTodos += ideas.filter(({ kind }) => kind === "todo").length - right;
      }
      const { wanted, found, made, todos, todosFound, otherTodos } = count;
      if (name === "app") {
        const share = (some: number, all: number, what: string) =>
          expect.soft(part(some, all), `${what}, ${set}`);
        share(found, wanted, "ideas found").toBeGreaterThanOrEqual(LIMITS.found);
        share(todosFound, todos, "todos found").toBeGreaterThanOrEqual(LIMITS.todosFound);
        share(otherTodos, made, "wrong todos").toBeLessThanOrEqual(LIMITS.otherTodos);
      }
      table.push(
        `| ${name} | ${set} | ${part(found, wanted)}% | ${(made / wanted).toFixed(2)} | ${todosFound} of ${todos} | ${otherTodos} | ${lost} | ${invented} | ${(seconds / count.dumps).toFixed(1)} |`,
      );
      console.log(table.at(-1));
      const head = [
        "| Prompt | Dumps | Ideas found | Made for each wanted | Todos found | Other todos | Sentences lost | Notes not said | Seconds |",
        "|---|---|---|---|---|---|---|---|---|",
      ];
      // After each, so that stopping early loses nothing.
      writeFileSync(path, `${[...head, ...table, ...report].join("\n")}\n`);
    }
  }
});
