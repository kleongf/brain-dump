import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Brain, onRated } from "../../src/main/brain";
import { BrainStore } from "../../src/main/db";
import { ChatModel, MeaningModel } from "../../src/main/models";
import type { Entry, Graph, SpaceId } from "../../src/shared/types";
import { SMALL_DUMPS } from "./small-dumps";

/**
 * Do ideas from short dumps find their topic, even if they do not name it? The
 * real models do all that the app does with a dump: once with each dump in a
 * space of its own, and once with all of them in one graph. LAB_REPORT is where
 * to write what came of it, to be read.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-recorded.jsonl");
const report: string[] = [];
const quiet = () => {};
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
    onEntry: ({ status, ...entry }) => {
      if (status === "done" || status === "error") onDone({ status, ...entry });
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
});

/** An idea has the subject of its sentences. It is null if there is more than one. */
function subjectOf(id: string): string | null {
  const subjects = store.getPassages(id).flatMap(({ entryId, start, end }) => {
    let from = 0;
    const dump = SMALL_DUMPS.find((dump) => textOf(dump) === store.getEntry(entryId)!.text)!;
    return dump.flatMap(([subject, sentence]) => {
      const at = from;
      from += sentence.length + 1;
      return subject && at < end && at + sentence.length > start ? [subject] : [];
    });
  });
  return new Set(subjects).size === 1 ? subjects[0]! : null;
}
const textOf = (dump: (typeof SMALL_DUMPS)[number]) =>
  dump.map(([, sentence]) => sentence).join(" ");

const seen = ({ nodes, topics }: Graph) =>
  nodes.map((node) => ({
    ...node,
    subject: subjectOf(node.id),
    topic: topics.find(({ nodeIds }) => nodeIds.includes(node.id)),
  }));

async function add(spaceId: SpaceId, text: string): Promise<void> {
  const done = new Promise<Entry>((resolve) => (onDone = resolve));
  brain.addDump(spaceId, text);
  expect((await done).error).toBeNull();
}

const PASSES = Number(process.env.LAB_RUNS ?? 3);

/** All that was rated when short dumps came into one graph, to try other rules on it. */
test("recorded", { timeout: 60 * 60_000 }, async () => {
  const lines: string[] = [];
  for (let pass = 0; pass < PASSES; pass++) {
    const { id: spaceId } = store.createSpace(`Pass ${pass + 1}`);
    const rated: object[] = [];
    onRated.tell = ({ title, about }, others) => rated.push({ title, about, others });
    for (const dump of SMALL_DUMPS) await add(spaceId, textOf(dump));
    const graph = await brain.graph(spaceId);
    const nodes = seen(graph).map(({ id, title, about, subject, topic }) => ({
      id,
      title,
      about,
      subject,
      inTopic: topic?.id ?? null,
      vector: [...(store.getTopicVector(id, spaceId) ?? [])].map((number) =>
        Math.round(number * 1e4),
      ),
    }));
    const edges = graph.edges.map(({ a, b }) => [a, b]);
    lines.push(JSON.stringify({ pass, nodes, edges, rated }));
    writeFileSync(path, `${lines.join("\n")}\n`);
  }
});
