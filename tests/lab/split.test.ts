import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { GRAPH_SAMPLING, MAX_IDEA_TOKENS } from "../../src/main/config";
import { findIdeas, type Sorter } from "../../src/main/graph/ideas";
import { yesOf } from "../../src/main/graph/link";
import { missed } from "../../src/main/graph/missed";
import { cutSentences } from "../../src/main/graph/sentences";
import { cutParts, type Found, type Idea } from "../../src/main/graph/split";
import { weigh, write } from "../../src/main/llm";
import { ChatModel } from "../../src/main/models";
import type { GraphNode } from "../../src/shared/types";
import { DUMPS } from "../trial/dumps";
import { madeUp, match, part } from "../trial/score";
import { FRESH } from "./more-dumps";
import { VARIANTS } from "./split-variants";

/**
 * Does the real model find the ideas in a dump that a person would? Tries
 * other prompts beside the app's own, and writes all that came of it to
 * LAB_REPORT, to be read. Only the ones in LAB_VARIANTS, if it is set.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-split.md");

const chat = new ChatModel(
  () => {},
  () => {},
);
const signal = new AbortController().signal;

beforeAll(async () => {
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

const SETS = { trial: DUMPS, fresh: FRESH };

test("ideas are those that a person would find", { timeout: 60 * 60_000 }, async () => {
  const chosen = process.env.LAB_VARIANTS?.split(",") ?? Object.keys(VARIANTS);
  const table: string[] = [];
  const report: string[] = [];
  /** How likely each todo is to be one, to choose TODO_LIKELY by. */
  const checked: string[] = [];
  for (const name of chosen) {
    const change = VARIANTS[name]!;
    const model: Sorter = {
      write: async ([system, ...prompt], schema) => {
        const messages = [{ ...system!, content: change(system!.content) }, ...prompt];
        const options = { sampling: GRAPH_SAMPLING, maxTokens: MAX_IDEA_TOKENS, signal, schema };
        return (await write(await chat.server(signal), messages, options)).text;
      },
      howLikely: async (prompt) => {
        const likely = yesOf(await weigh(await chat.server(signal), prompt, signal));
        const [, thing] = /The thing: (.*)/.exec(prompt.at(-1)!.content)!;
        checked.push(`${likely.toFixed(2)} ${thing}`);
        return likely;
      },
    };
    for (const [set, dumps] of Object.entries(SETS)) {
      const count = { wanted: 0, found: 0, made: 0, todos: 0, todosFound: 0, otherTodos: 0 };
      let [lost, invented, seconds] = [0, 0, 0];
      report.push(`\n# ${name}, ${set}`);
      for (const { text, ideas: wanted } of dumps) {
        const started = Date.now();
        // A Friday, as good as any other day.
        const ideas = await findIdeas(text, new Date("2026-12-25T10:00:00"), model, (line) =>
          report.push(line),
        );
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
        const whole = cutParts(cutSentences(text), 1e9)[0]!;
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
      table.push(
        `| ${name} | ${set} | ${part(found, wanted)}% | ${(made / wanted).toFixed(2)} | ${todosFound} of ${todos} | ${otherTodos} | ${lost} | ${invented} | ${(seconds / dumps.length).toFixed(1)} |`,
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
