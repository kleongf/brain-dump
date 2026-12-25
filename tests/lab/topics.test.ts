import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CANDIDATES, MAX_NAME_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { meaningOf, nearest } from "../../src/main/graph/find";
import { namePrompt, readName, Topics } from "../../src/main/graph/topics";
import { chooseLinks, closeness, gradeOf, gradePrompt } from "../../src/main/graph/link";
import { weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { TOPICS } from "../app/sample";
import { SPACES } from "./ideas";
import { DUMPS_BY_SUBJECT } from "./subjects";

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
  title: string;
  notes: string[];
  /** Places in the list of earlier ideas that it is linked to. */
  links: number[];
}

/** Links as the app draws them when the ideas come up one after the other. */
async function linked(ideas: Omit<Known, "links">[]): Promise<Known[]> {
  const server = await chat.server(signal);
  const vectors = await meaning.read(ideas.map(meaningOf), "idea");
  const result: Known[] = [];
  for (const [index, idea] of ideas.entries()) {
    const before = vectors.slice(0, index).map((vector, at) => ({ id: String(at), vector }));
    const rated = [];
    for (const { id, score } of nearest(vectors[index]!, before, CANDIDATES)) {
      const grade = gradeOf(await weigh(server, gradePrompt(idea, ideas[Number(id)]!), signal));
      rated.push({ to: Number(id), closeness: closeness(score, grade) });
    }
    result.push({ ...idea, links: chooseLinks(rated).map(({ to }) => to) });
  }
  return result;
}

const lab = Object.entries(SPACES).flatMap(([subject, { ideas, strong }]) =>
  ideas.map(({ id, title, notes }) => ({ subject, id, title, notes, strong })),
);
const withLinks = lab.map(({ subject, id, strong, ...idea }): Known => ({
  ...idea,
  subject,
  links: strong
    .split(" ")
    .map((pair) => pair.split("-"))
    .filter(([, later]) => later === id)
    .map(([earlier]) => lab.findIndex((one) => one.subject === subject && one.id === earlier)),
}));
const sample = Object.entries(TOPICS).flatMap(([subject, ideas]) =>
  ideas.map(([, title, notes]) => ({ subject, title, notes })),
);
const dumps = DUMPS_BY_SUBJECT.map((dump) =>
  dump.map(([subject, title, ...notes]) => ({ subject, title, notes })),
);

/**
 * Of the pairs in one topic, how many are about one subject (pure), and of the
 * pairs about one subject, how many are in one topic (whole), in percent. A
 * little below what was measured when the numbers were chosen. Topics smaller
 * than a subject are fine, but not those that mix subjects.
 */
const CASES: [string, () => Known[] | Promise<Known[]>, { pure: number; whole: number }][] = [
  [
    "lab, by meaning alone",
    () => lab.map((idea) => ({ ...idea, links: [] })),
    { pure: 68, whole: 32 },
  ],
  ["lab, with the links that belong there", () => withLinks, { pure: 70, whole: 33 }],
  ["sample, as the app links it", () => linked(sample), { pure: 64, whole: 54 }],
  ["subjects, as the app links them", () => linked(dumps.flat()), { pure: 70, whole: 74 }],
  // Four ideas are few, and still one topic.
  ["the first dump of all", () => linked(dumps[0]!), { pure: 100, whole: 100 }],
];

test.each(CASES)("%s", { timeout: 300_000 }, async (name, make, limits) => {
  const ideas = await make();
  const store = new BrainStore(":memory:");
  const topics = new Topics(store, randomUUID);
  const entry = store.addEntry("dump", null, "Some words.");
  const plan = ideas.map(({ title, notes, links }, index): PlannedIdea => ({
    key: String(index),
    kind: "idea",
    title,
    notes,
    due: null,
    about: null,
    passages: [],
    vector: null,
    sameAs: null,
    links: links.map((to) => ({ to: String(to), reason: "" })),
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
  const lines = [`${name}: ${found.length} topics, pure ${pure}%, whole ${whole}%`];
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
