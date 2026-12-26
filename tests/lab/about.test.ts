import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Brain } from "../../src/main/brain";
import { BrainStore } from "../../src/main/db";
import { ChatModel, MeaningModel } from "../../src/main/models";
import type { Entry, Graph, SpaceId } from "../../src/shared/types";
import { SMALL_DUMPS, SMALL_QUESTIONS } from "./small-dumps";

/**
 * Do ideas from short dumps find their topic, even if they do not name it? The
 * real models do all that the app does with a dump: once with each dump in a
 * space of its own, and once with all of them in one graph. LAB_REPORT is where
 * to write what came of it, to be read.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-about.md");
/** In percent, and a little worse than what was measured. */
const LIMITS = {
  about: { right: 95, found: 62 },
  alone: { right: 90, found: 58 },
  together: { right: 58, found: 52 },
  /** Not more, because some links to another subject are wanted: one idea helps
   * with the other. In five runs, it was 68 to 81. */
  linksWithin: 65,
  /** Of the ideas about a subject, how many a search for it finds. */
  searched: 58,
};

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

/** Of the pairs that are put together, how many belong together, and the other way around. */
class Pairs {
  private readonly count = { together: 0, belong: 0, both: 0 };

  add<T extends { subject: string | null }>(ideas: T[], isTogether: (a: T, b: T) => boolean): void {
    const known = ideas.filter(({ subject }) => subject);
    for (const [index, one] of known.entries()) {
      for (const other of known.slice(0, index)) {
        const together = isTogether(one, other);
        const belong = one.subject === other.subject;
        this.count.together += Number(together);
        this.count.belong += Number(belong);
        this.count.both += Number(together && belong);
      }
    }
  }

  get right(): number {
    return Math.round((100 * this.count.both) / this.count.together);
  }
  get found(): number {
    return Math.round((100 * this.count.both) / this.count.belong);
  }
}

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
type Seen = ReturnType<typeof seen>[number];
const inOneTopic = (one: Seen, other: Seen) => !!one.topic && one.topic === other.topic;

async function add(spaceId: SpaceId, text: string): Promise<void> {
  const done = new Promise<Entry>((resolve) => (onDone = resolve));
  brain.addDump(spaceId, text);
  expect((await done).error).toBeNull();
}

test("ideas from short dumps find their topic", { timeout: 60 * 60_000 }, async () => {
  const about = new Pairs();
  const alone = new Pairs();
  const together = new Pairs();
  const tell = (ideas: Seen[]) => {
    for (const { about, title, subject, topic } of ideas) {
      report.push(`- ${topic?.name ?? "—"} · ${about} · ${title} (${subject})`);
    }
  };
  for (const [index, dump] of SMALL_DUMPS.entries()) {
    const { id } = store.createSpace(`Dump ${index + 1}`);
    await add(id, textOf(dump));
    const ideas = seen(await brain.graph(id));
    about.add(ideas, (one, other) => one.about?.toLowerCase() === other.about?.toLowerCase());
    alone.add(ideas, inOneTopic);
    report.push(`\n> ${textOf(dump)}\n`);
    tell(ideas);
  }
  for (const dump of SMALL_DUMPS) await add(null, textOf(dump));
  const graph = await brain.graph(null);
  const ideas = seen(graph);
  together.add(ideas, inOneTopic);
  report.push("\n# All in one\n");
  const order = graph.topics.map(({ id }) => id);
  const rank = ({ topic }: Seen) => (topic ? order.indexOf(topic.id) : order.length);
  tell(ideas.toSorted((one, other) => rank(one) - rank(other)));

  const subjects = new Map(ideas.map(({ id, subject }) => [id, subject]));
  const known = graph.edges.filter(({ a, b }) => subjects.get(a) && subjects.get(b));
  const within = known.filter(({ a, b }) => subjects.get(a) === subjects.get(b));
  report.push("\n# Links between subjects\n");
  const titles = new Map(ideas.map(({ id, title }) => [id, title]));
  for (const { a, b, reason } of known.filter((edge) => !within.includes(edge))) {
    report.push(`- ${titles.get(a)} — ${titles.get(b)}: ${reason}`);
  }
  const linksWithin = Math.round((100 * within.length) / known.length);
  const lines = Object.entries({ about, alone, together }).map(
    ([name, { right, found }]) => `| ${name} | ${right}% | ${found}% |`,
  );
  const table = ["| Pairs | Right | Found |", "|---|---|---|", ...lines];
  table.push(
    `\n${graph.topics.length} topics, ${known.length} links, ${linksWithin}% of them within a subject`,
  );
  process.stdout.write(`${table.join("\n")}\n`);
  writeFileSync(path, `${[...table, ...report].join("\n")}\n`);

  let [wanted, searched] = [0, 0];
  for (const [question, subject] of SMALL_QUESTIONS) {
    const those = ideas.filter((idea) => idea.subject === subject);
    const found = new Set((await brain.find(question, null)).map(({ id }) => id));
    wanted += those.length;
    searched += those.filter(({ id }) => found.has(id)).length;
  }
  const share = Math.round((100 * searched) / wanted);
  process.stdout.write(`Searches find ${share}% of a subject\n`);
  expect.soft(share, "searched").toBeGreaterThanOrEqual(LIMITS.searched);
  for (const [name, pairs] of Object.entries({ about, alone, together })) {
    const { right, found } = LIMITS[name as "about"];
    expect.soft(pairs.right, `${name}, right`).toBeGreaterThanOrEqual(right);
    expect.soft(pairs.found, `${name}, found`).toBeGreaterThanOrEqual(found);
  }
  expect.soft(linksWithin).toBeGreaterThanOrEqual(LIMITS.linksWithin);
});
