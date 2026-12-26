import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Brain } from "../../src/main/brain";
import { BrainStore } from "../../src/main/db";
import { ChatModel, MeaningModel } from "../../src/main/models";
import type { Entry, GraphNode, SpaceId } from "../../src/shared/types";
import { DUMPS, LINKS, QUESTIONS, type TrialDump } from "./dumps";
import { judge, linksBetween, madeUp, match, part, textOf, wordsIn } from "./score";

/**
 * Can the real models turn dumps into a graph worth having? Needs an Apple
 * Silicon Mac with the models, and nothing else that uses much memory.
 *
 *   BRAIN_PYTHON  the project's Python, python/.venv/bin/python
 *   TRIAL_REPORT  where to write everything, as Markdown to read
 *
 * The limits were set before the first run. They are not to be lowered to
 * make a run pass.
 */
const LIMITS = {
  ideas: 85,
  links: 80,
  questions: 80,
  secondsPerMinute: 30,
  madeForEachWanted: 1.6,
};
/** How many words somebody says in a minute. */
const WORDS_PER_MINUTE = 150;

const path = process.env.TRIAL_REPORT ?? resolve("trial-report.md");
const report: string[] = [];
const say = (line = "") => report.push(line);

const log = (line: string) => logs.push(line);
const logs: string[] = [];
const chat = new ChatModel(() => {}, log);
const meaning = new MeaningModel(() => {}, log);
const store = new BrainStore(":memory:");
const waiting = new Map<string, (entry: Entry) => void>();
const brain = new Brain(
  store,
  {
    chat: (signal) => chat.server(signal),
    meaning: (texts, as) => meaning.read(texts, as),
    meaningReady: () => meaning.state.state === "ready",
  },
  {
    onEntry: (entry) => {
      if (entry.status === "waiting" || entry.status === "working") return;
      waiting.get(entry.id)?.(entry);
    },
    onGraph: () => {},
    onSorted: () => {},
    log,
  },
);
const done = (entry: Entry) => new Promise<Entry>((resolve) => waiting.set(entry.id, resolve));

beforeAll(async () => {
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    // With tests/fakes, only this file itself is tried.
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  };
  meaning.start(setup);
  await meaning.ready();
  chat.start(setup);
  await chat.ready();
}, 300_000);

afterAll(() => {
  brain.close();
  chat.stop();
  meaning.stop();
  writeFileSync(path, `${report.join("\n")}\n`);
  console.log(`The whole report is in ${path}`);
});

test("dumps become a graph worth having", { timeout: 60 * 60_000 }, async () => {
  const spaces = new Map<TrialDump["space"], SpaceId>([["life", null]]);
  for (const { space } of DUMPS) {
    if (!spaces.has(space)) spaces.set(space, store.createSpace(space).id);
  }
  /** Which wanted ideas a node stands for. */
  const names = new Map<string, string[]>();
  const place = new Map<string, GraphNode>();
  const missed: string[] = [];
  const wrong: string[] = [];
  const invented: string[] = [];
  const times: { words: number; seconds: number }[] = [];
  let wanted = 0;
  let made = 0;

  say("# Trial\n\n## Dumps");
  for (const [index, dump] of DUMPS.entries()) {
    const spaceId = spaces.get(dump.space)!;
    const started = Date.now();
    const added = brain.addDump(spaceId, dump.text);
    const entry = await done(added);
    const seconds = (Date.now() - started) / 1000;
    times.push({ words: wordsIn(dump), seconds });
    say(`\n### ${index + 1}. ${dump.space}, ${wordsIn(dump)} words, ${seconds.toFixed(1)} s`);
    say(`\n> ${dump.text}\n`);
    if (entry.status !== "done") {
      say(`**${entry.status}: ${entry.error}**`);
      wrong.push(`dump ${index + 1} ended as ${entry.status}`);
      continue;
    }
    const { nodes } = store.getGraph(spaceId);
    const came = nodes.filter(({ id }) =>
      store.getPassages(id).some(({ entryId }) => entryId === entry.id),
    );
    made += came.length;
    const found = match(dump.ideas, came);
    for (const node of came) {
      const grew = node.mentions > 1 ? ` (in ${node.mentions} dumps)` : "";
      say(`- **${node.title}** · ${node.kind}${node.due ? ` · due ${node.due}` : ""}${grew}`);
      for (const { text } of node.notes) {
        say(`  - ${text}`);
        const all = store.getPassages(node.id).map((passage) => passage.entryId);
        const said = [...new Set(all)].map((id) => store.getEntry(id)!.text).join(" ");
        const extra = madeUp(text, said);
        if (extra.length > 1) invented.push(`“${text}” (${extra.join(", ")})`);
      }
    }
    for (const idea of dump.ideas) {
      wanted++;
      const node = found.get(idea.id);
      if (!node) {
        missed.push(idea.id);
        say(`- MISSED: ${idea.id}`);
        continue;
      }
      place.set(idea.id, node);
      names.set(node.id, [...(names.get(node.id) ?? []), idea.id]);
      if (idea.kind && node.kind !== idea.kind) {
        wrong.push(`${idea.id} is a ${node.kind}, not a ${idea.kind}`);
      }
      const day = node.due ? new Date(`${node.due}T12:00`).getDay() : null;
      if (idea.day !== undefined && day !== idea.day) {
        wrong.push(`${idea.id} is due ${node.due}, not on day ${idea.day}`);
      }
      if (idea.again && place.get(idea.again)?.id !== node.id) {
        wrong.push(`${idea.id} did not join ${idea.again}`);
      }
    }
  }

  say("\n## Links\n");
  const verdicts = { good: 0, bad: 0, look: 0 };
  for (const spaceId of spaces.values()) {
    for (const [one, other, reason] of linksBetween(store.getGraph(spaceId))) {
      const verdict = judge(names.get(one.id) ?? [], names.get(other.id) ?? []);
      verdicts[verdict]++;
      say(`- [${verdict}] ${one.title} — ${other.title}: ${reason}`);
    }
  }
  const linked = LINKS.filter(([a, b]) => {
    const [one, other] = [place.get(a), place.get(b)];
    if (!one || !other) return false;
    if (one.id === other.id) return true;
    const { edges } = store.getGraph(one.spaceId);
    return edges.some(
      (edge) => [edge.a, edge.b].sort().join() === [one.id, other.id].sort().join(),
    );
  });

  say("\n## Questions\n");
  let answered = 0;
  for (const [space, question, ideas] of QUESTIONS) {
    const started = Date.now();
    await brain.find(question, spaces.get(space));
    const searching = Date.now() - started;
    const entry = await done(brain.ask(spaces.get(space)!, question));
    const found = store.getNodes(entry.found);
    const rank = found.findIndex(({ id }) => ideas.some((idea) => place.get(idea)?.id === id));
    if (rank >= 0 && rank < 5) answered++;
    say(`### ${question}\n`);
    say(`${rank < 0 ? "**NOT FOUND**" : `Found at ${rank + 1}`}, in ${searching} ms`);
    say(found.map((node, index) => `${index + 1}. ${textOf(node).slice(0, 100)}`).join("\n"));
    say(`\n> ${entry.answer.replaceAll("\n", "\n> ")}\n`);
  }

  const perMinute = times
    .filter(({ words }) => words >= 60)
    .map(({ words, seconds }) => (seconds / words) * WORDS_PER_MINUTE)
    .sort((a, b) => a - b);
  const result = {
    ideas: part(wanted - missed.length, wanted),
    // At best. Somebody has to read those marked "look" to know the real number.
    linksAtBest: part(verdicts.good + verdicts.look, verdicts.good + verdicts.bad + verdicts.look),
    linksToLookAt: `${verdicts.look} of ${verdicts.good + verdicts.bad + verdicts.look}`,
    expectedLinks: part(linked.length, LINKS.length),
    questions: part(answered, QUESTIONS.length),
    secondsPerMinute: Math.round(perMinute[Math.floor(perMinute.length / 2)] ?? 0),
    slowestPerMinute: Math.round(perMinute.at(-1) ?? 0),
    madeForEachWanted: Math.round((made / wanted) * 100) / 100,
  };
  const summary = [
    "\n## Result\n",
    ...Object.entries(result).map(([name, value]) => `- ${name}: ${value}`),
    `- missed ideas: ${missed.join(", ") || "none"}`,
    `- links not drawn: ${
      LINKS.filter((pair) => !linked.includes(pair))
        .map((pair) => pair.join("+"))
        .join(", ") || "none"
    }`,
    `- other mistakes: ${wrong.join("; ") || "none"}`,
    `- notes with words that were not said: ${invented.length}`,
    ...invented.map((note) => `  - ${note}`),
    `- log: ${logs.filter((line) => /^\[(dump|links|meaning|question)\]/.test(line)).length} lines`,
    ...logs
      .filter((line) => /^\[(dump|links|meaning|question)\]/.test(line))
      .map((line) => `  - ${line}`),
  ];
  summary.forEach(say);
  console.log(summary.join("\n"));

  expect.soft(result.ideas, "ideas found").toBeGreaterThanOrEqual(LIMITS.ideas);
  expect.soft(result.linksAtBest, "links that make sense").toBeGreaterThanOrEqual(LIMITS.links);
  expect.soft(result.questions, "questions").toBeGreaterThanOrEqual(LIMITS.questions);
  // Every sentence as an idea of its own would find all of them, and help nobody.
  expect
    .soft(result.madeForEachWanted, "ideas made for each one wanted")
    .toBeLessThanOrEqual(LIMITS.madeForEachWanted);
  expect
    .soft(result.secondsPerMinute, "seconds for a minute of talking")
    .toBeLessThanOrEqual(LIMITS.secondsPerMinute);
});
