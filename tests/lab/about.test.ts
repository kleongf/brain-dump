import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CANDIDATES,
  GRAPH_SAMPLING,
  MAX_IDEA_TOKENS,
  REASON_SAMPLING,
} from "../../src/main/config";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { findAbouts } from "../../src/main/graph/about";
import { meaningOf, nearest } from "../../src/main/graph/find";
import { findIdeas } from "../../src/main/graph/ideas";
import { chooseLinks, closeness, gradeOf, gradePrompt, yesOf } from "../../src/main/graph/link";
import { cutSentences } from "../../src/main/graph/sentences";
import type { Idea } from "../../src/main/graph/split";
import { Topics } from "../../src/main/graph/topics";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import type { ReadAs } from "../../src/main/models";
import { ABOUTS } from "./about-variants";
import { Recording } from "./recording";
import { SMALL_DUMPS } from "./small-dumps";

/**
 * Do ideas from short dumps find their topic, even if they do not name it?
 * The dumps go through all that the app does with them, once each alone, and
 * once all into one graph. LAB_RUNS, LAB_REPORT, LAB_ANSWERS, and LAB_REPLAY
 * are as in split.test.ts.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-about.md");
const runs = Number(process.env.LAB_RUNS ?? 1);
const answers = new Recording(process.env.LAB_ANSWERS, process.env.LAB_REPLAY === "1");
const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;
/** A Friday, as good as any other day. */
const NOW = new Date("2026-12-25T10:00:00");

beforeAll(async () => {
  if (answers.replay) return;
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

const howLikely = (prompt: PromptMessage[]) =>
  answers.get(prompt, async () => weigh(await chat.server(signal), prompt, signal));

const writer =
  (run: number, sampling: typeof GRAPH_SAMPLING | typeof REASON_SAMPLING) =>
  (messages: PromptMessage[], schema: object) =>
    answers.get({ run, messages }, async () => {
      const options = { sampling, maxTokens: MAX_IDEA_TOKENS, signal, schema };
      return (await write(await chat.server(signal), messages, options)).text;
    });

async function read(texts: string[], as: ReadAs): Promise<Float32Array[]> {
  const vectors: Float32Array[] = [];
  for (const text of texts) {
    const numbers = await answers.get({ text, as }, async () => {
      const [vector] = await meaning.read([text], as);
      return [...vector!].map((number) => Math.round(number * 1e4) / 1e4);
    });
    vectors.push(new Float32Array(numbers));
  }
  return vectors;
}

interface Known extends Idea {
  dump: number;
  /** Null if its sentences are about more than one. */
  subject: string | null;
}

/** Links as the app draws them when the ideas come up one after the other. */
async function linked(ideas: Known[]): Promise<PlannedIdea[]> {
  const vectors = await read(ideas.map(meaningOf), "idea");
  const plan: PlannedIdea[] = [];
  for (const [index, idea] of ideas.entries()) {
    const before = vectors.slice(0, index).map((vector, at) => ({ id: String(at), vector }));
    const rated = [];
    for (const { id, score } of nearest(vectors[index]!, before, CANDIDATES)) {
      const grade = gradeOf(await howLikely(gradePrompt(idea, ideas[Number(id)]!)));
      rated.push({ to: id, reason: "", closeness: closeness(score, grade) });
    }
    const links = chooseLinks(rated);
    plan.push({ ...idea, key: String(index), about: null, vector: null, sameAs: null, links });
  }
  return plan;
}

interface Pairs {
  /** In one topic, about one subject, and both. */
  topic: number;
  subject: number;
  both: number;
}

/** Which topic each idea ends up in, or -1. */
async function topicsOf(plan: PlannedIdea[], vectors: Float32Array[]): Promise<number[]> {
  const store = new BrainStore(":memory:");
  const topics = new Topics(store, randomUUID);
  store.applyDump(store.addEntry("dump", null, "Some words.").id, plan);
  const { nodes } = store.getGraph(null);
  nodes.forEach(({ id }, index) => topics.learn(id, vectors[index]!));
  await topics.sort(null);
  const found = store.getTopics(null);
  store.close();
  return nodes.map(({ id }) => found.findIndex(({ nodeIds }) => nodeIds.includes(id)));
}

function count(ideas: Known[], groupOf: (string | number)[], alone: string | number, sums: Pairs) {
  for (const [one, { subject }] of ideas.entries()) {
    for (let other = 0; other < one; other++) {
      if (!subject || !ideas[other]!.subject) continue;
      const isTopic = groupOf[one] !== alone && groupOf[one] === groupOf[other];
      const isSubject = subject === ideas[other]!.subject;
      sums.topic += Number(isTopic);
      sums.subject += Number(isSubject);
      sums.both += Number(isTopic && isSubject);
    }
  }
}
const show = ({ topic, subject, both }: Pairs) =>
  `${Math.round((100 * both) / topic)}% | ${Math.round((100 * both) / subject)}%`;

test("ideas from short dumps find their topic", { timeout: 60 * 60_000 }, async () => {
  const table = [
    "| Way | Same words in a dump: right | found | Alone: right | found | All in one: right | found | Seconds for each dump |",
    "|---|---|---|---|---|---|---|---|",
  ];
  const report: string[] = [];
  const runsOfDumps: Known[][][] = [];
  for (let run = 0; run < runs; run++) {
    const dumps: Known[][] = [];
    for (const [dump, sentences] of SMALL_DUMPS.entries()) {
      const text = sentences.map(([, sentence]) => sentence).join(" ");
      const cut = cutSentences(text);
      const model = {
        write: writer(run, GRAPH_SAMPLING),
        howLikely: async (prompt: PromptMessage[]) => yesOf(await howLikely(prompt)),
      };
      const ideas = await findIdeas(text, NOW, model, (line) => report.push(line));
      let from = 0;
      const places = sentences.map(([subject, sentence]) => {
        const start = from;
        from += sentence.length + 1;
        return { subject, start, end: start + sentence.length };
      });
      expect(cut.length).toBeGreaterThanOrEqual(sentences.length);
      dumps.push(
        ideas.map((idea) => {
          const about = places.filter(({ start, end }) =>
            idea.passages.some((one) => one.start < end && one.end > start),
          );
          const subjects = new Set(about.flatMap(({ subject }) => subject ?? []));
          return { ...idea, dump, subject: subjects.size === 1 ? [...subjects][0]! : null };
        }),
      );
    }
    runsOfDumps.push(dumps);
  }
  for (const [name, { change, textOf }] of Object.entries(ABOUTS)) {
    const same: Pairs = { topic: 0, subject: 0, both: 0 };
    const alone: Pairs = { topic: 0, subject: 0, both: 0 };
    const together: Pairs = { topic: 0, subject: 0, both: 0 };
    let seconds = 0;
    report.push(`\n# ${name}`);
    for (const [run, dumps] of runsOfDumps.entries()) {
      const all: (string | null)[] = [];
      for (const [dump, ideas] of dumps.entries()) {
        const text = SMALL_DUMPS[dump]!.map(([, sentence]) => sentence).join(" ");
        const started = Date.now();
        const abouts = change
          ? await findAbouts(text, ideas, async (prompt, schema) => {
              const asked = change.ask(prompt, schema);
              return change.read(await writer(run, REASON_SAMPLING)(asked.prompt, asked.schema));
            })
          : ideas.map(() => null);
        seconds += (Date.now() - started) / 1000;
        all.push(...abouts);
        count(
          ideas,
          abouts.map((about) => about?.toLowerCase() ?? ""),
          "",
          same,
        );
        const vectors = await read(
          ideas.map((idea, index) => textOf(meaningOf(idea), abouts[index]!)),
          "topic",
        );
        const topicOf = await topicsOf(await linked(ideas), vectors);
        count(ideas, topicOf, -1, alone);
        report.push(`\n> ${text}\n`);
        for (const [index, { title, subject }] of ideas.entries()) {
          report.push(`- ${topicOf[index]} · ${abouts[index]} · ${title} (${subject})`);
        }
      }
      const ideas = dumps.flat();
      const vectors = await read(
        ideas.map((idea, index) => textOf(meaningOf(idea), all[index]!)),
        "topic",
      );
      const topicOf = await topicsOf(await linked(ideas), vectors);
      count(ideas, topicOf, -1, together);
      report.push("\n## All in one\n");
      const order = [...ideas.keys()].sort((one, other) => topicOf[one]! - topicOf[other]!);
      for (const index of order) {
        const { title, subject } = ideas[index]!;
        report.push(`- ${topicOf[index]} · ${all[index]} · ${title} (${subject})`);
      }
    }
    const each = (seconds / runs / SMALL_DUMPS.length).toFixed(1);
    table.push(`| ${name} | ${show(same)} | ${show(alone)} | ${show(together)} | ${each} |`);
    console.log(table.at(-1));
    writeFileSync(path, `${[...table, ...report].join("\n")}\n`);
  }
});
