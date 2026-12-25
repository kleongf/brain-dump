import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { MAX_NAME_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { meaningOf } from "../../src/main/graph/find";
import { namePrompt, readName, Topics } from "../../src/main/graph/topics";
import { write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { TOPICS } from "../app/sample";
import { SPACES } from "./ideas";

/**
 * Do ideas about one subject end up in one topic, and does its name say what
 * they are about? Run this after a change to graph/topics.ts, to its numbers in
 * config.ts, or to what the model for meaning is asked. The names are printed,
 * for a person to judge.
 */
const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;

beforeAll(async () => {
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve("python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

interface Known {
  subject: string;
  key: string;
  title: string;
  notes: string[];
  links: string[];
}
const lab = (withLinks: boolean): Known[] =>
  Object.entries(SPACES).flatMap(([subject, { ideas, strong }]) =>
    ideas.map(({ id, title, notes }) => ({
      subject,
      key: `${subject}-${id}`,
      title,
      notes,
      links: strong
        .split(" ")
        .map((pair) => pair.split("-"))
        .flatMap(([a, b]) => (withLinks && b === id ? [`${subject}-${a}`] : [])),
    })),
  );
const sample: Known[] = Object.entries(TOPICS).flatMap(([subject, ideas]) =>
  ideas.map(([, title, notes]) => ({ subject, key: title, title, notes, links: [] })),
);

/**
 * Of the pairs in one topic, how many are about one subject (pure), and of the
 * pairs about one subject, how many are in one topic (whole), in percent. A
 * little below what was measured when the numbers were chosen.
 */
const CASES: [string, Known[], { pure: number; whole: number }][] = [
  ["lab, by meaning alone", lab(false), { pure: 65, whole: 48 }],
  ["lab, with the links that belong there", lab(true), { pure: 70, whole: 52 }],
  ["sample, by meaning alone", sample, { pure: 46, whole: 62 }],
];

test.each(CASES)("%s", { timeout: 300_000 }, async (_, ideas, limits) => {
  const store = new BrainStore(":memory:");
  const topics = new Topics(store, randomUUID);
  const entry = store.addEntry("dump", null, "Some words.");
  const plan = ideas.map(({ key, title, notes, links }): PlannedIdea => ({
    key,
    kind: "idea",
    title,
    notes,
    due: null,
    passages: [],
    vector: null,
    sameAs: null,
    links: links.map((to) => ({ to, reason: "" })),
  }));
  store.applyDump(entry.id, plan);
  const { nodes } = store.getGraph(null);
  const vectors = await meaning.read(ideas.map(meaningOf), "topic");
  nodes.forEach(({ id }, index) => topics.learn(id, vectors[index]!));
  await topics.sort(null);

  const found = store.getGraph(null).topics;
  const topicOf = nodes.map(({ id }) => found.findIndex(({ nodeIds }) => nodeIds.includes(id)));
  const pairs = { both: 0, topic: 0, subject: 0 };
  for (const [one, topic] of topicOf.entries()) {
    for (let other = 0; other < one; other++) {
      const isTopic = topic >= 0 && topic === topicOf[other];
      const isSubject = ideas[one]!.subject === ideas[other]!.subject;
      pairs.topic += Number(isTopic);
      pairs.subject += Number(isSubject);
      pairs.both += Number(isTopic && isSubject);
    }
  }
  const pure = Math.round((100 * pairs.both) / pairs.topic);
  const whole = Math.round((100 * pairs.both) / pairs.subject);
  const lines = [`${found.length} topics, pure ${pure}%, whole ${whole}%`];
  const server = await chat.server(signal);
  for (const { nodeIds } of found) {
    const titles = nodeIds.map((id) => nodes.find((node) => node.id === id)!.title);
    const options = { sampling: REASON_SAMPLING, maxTokens: MAX_NAME_TOKENS, signal };
    const { text } = await write(server, namePrompt(titles), options);
    lines.push(`${readName(text)} <- ${JSON.stringify(text)}\n    ${titles.join(" | ")}`);
    expect.soft(readName(text), text).not.toBeNull();
  }
  process.stdout.write(`${lines.join("\n")}\n\n`);
  expect.soft(pure).toBeGreaterThanOrEqual(limits.pure);
  expect.soft(whole).toBeGreaterThanOrEqual(limits.whole);
});
