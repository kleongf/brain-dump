import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Brain } from "../../src/main/brain";
import { BrainStore } from "../../src/main/db";
import { ChatModel, MeaningModel } from "../../src/main/models";
import type { Entry } from "../../src/shared/types";
import { BELONG, BELONG_TOO, DO_NOT, DO_NOT_EITHER } from "./apart";
import { SMALL_DUMPS } from "./small-dumps";

/**
 * Do two things find each other that a person said on different days, and that
 * are about different things? All of them are in one graph, together with the
 * dumps from small-dumps.ts, and the real models do what the app does with a
 * dump. LAB_REPORT is where to write which links came of it, to be read.
 */
const path = process.env.LAB_REPORT ?? resolve("lab-apart.md");
/**
 * In percent of the 48 pairs, and a little worse than what was measured: 13 to
 * 19 found, and 2 to 4 wrong. Before HELPS_FROM, it was 8 and 6.
 */
const LIMITS = { found: 12, wrong: 6 };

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
    onEntry: (entry) => {
      if (entry.status === "done" || entry.status === "error") onDone(entry);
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

async function add(text: string): Promise<string> {
  const done = new Promise<Entry>((resolve) => (onDone = resolve));
  const { id } = brain.addDump(null, text);
  expect((await done).error).toBeNull();
  return id;
}

const PAIRS = [
  ...[...BELONG, ...BELONG_TOO].map((said) => ({ said, belong: true })),
  ...[...DO_NOT, ...DO_NOT_EITHER].map((said) => ({ said, belong: false })),
];

test("things said on different days find each other", { timeout: 60 * 60_000 }, async () => {
  const start = Date.now();
  const first: string[] = [];
  for (const { said } of PAIRS) first.push(await add(said[0]));
  for (const dump of SMALL_DUMPS) await add(dump.map(([, sentence]) => sentence).join(" "));
  const later: string[] = [];
  for (const { said } of PAIRS) later.push(await add(said[1]));
  const seconds = (Date.now() - start) / 1000 / (2 * PAIRS.length + SMALL_DUMPS.length);

  const { nodes, edges } = await brain.graph(null);
  const saidIn = new Map(
    nodes.map(({ id }) => [id, store.getPassages(id).map(({ entryId }) => entryId)]),
  );
  const nameOf = (id: string) => {
    const { title, about } = nodes.find((node) => node.id === id)!;
    return `${title} (${about})`;
  };
  const isBetween = (a: string, b: string, one: string, other: string) =>
    (saidIn.get(a)!.includes(one) && saidIn.get(b)!.includes(other)) ||
    (saidIn.get(b)!.includes(one) && saidIn.get(a)!.includes(other));
  const known = new Set<string>();
  const count = { found: 0, wrong: 0 };
  for (const [index, { said, belong }] of PAIRS.entries()) {
    const those = edges.filter(({ a, b }) => isBetween(a, b, first[index]!, later[index]!));
    for (const { id } of those) known.add(id);
    // Two of them may also have become one idea.
    const isOne = [...saidIn.values()].some(
      (ids) => ids.includes(first[index]!) && ids.includes(later[index]!),
    );
    const isLinked = those.length > 0 || isOne;
    if (isLinked) count[belong ? "found" : "wrong"]++;
    const what = isOne ? "ONE IDEA" : isLinked ? "linked" : "not linked";
    report.push(`- ${belong ? "yes" : "no"}, ${what}: ${said.join(" — ")}`);
  }
  report.push("\n# All other links between dumps\n");
  let others = 0;
  for (const { a, b, id, reason } of edges) {
    const isWithin = saidIn.get(a)!.some((entryId) => saidIn.get(b)!.includes(entryId));
    if (known.has(id) || isWithin) continue;
    others++;
    report.push(`- ${nameOf(a)} — ${nameOf(b)}: ${reason}`);
  }
  const part = (some: number) => Math.round((100 * some) / (PAIRS.length / 2));
  const result = { found: part(count.found), wrong: part(count.wrong) };
  const line = `${JSON.stringify(result)}, ${others} other links between dumps, ${edges.length} links and ${nodes.length} ideas in all, ${seconds.toFixed(1)} s for each dump`;
  process.stdout.write(`Apart: ${line}\n`);
  writeFileSync(path, `${line}\n\n${report.join("\n")}\n`);
  expect.soft(result.found, "found").toBeGreaterThanOrEqual(LIMITS.found);
  expect.soft(result.wrong, "wrong").toBeLessThanOrEqual(LIMITS.wrong);
});
