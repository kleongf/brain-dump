import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { Visits } from "../../src/main/visits";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const START = new Date("2026-03-02T09:00").getTime();

let store: BrainStore;
let visits: Visits;
let back: number;
beforeEach(() => {
  vi.useFakeTimers({ now: START });
  store = new BrainStore(":memory:");
  back = 0;
  visits = new Visits(store, () => back++);
});
afterEach(() => {
  store.close();
  vi.useRealTimers();
});

const wait = (time: number) => vi.setSystemTime(Date.now() + time);

/** Each idea is linked to the ones named behind it. */
function dump(ideas: Record<string, string[]>, source: string | null = null): string {
  const entry = store.addEntry("dump", null, "Some words.", source);
  const plan = Object.entries(ideas).map(([title, links]): PlannedIdea => ({
    key: title,
    kind: "idea",
    title,
    notes: [],
    due: null,
    about: null,
    passages: [{ start: 0, end: 4 }],
    vector: new Float32Array([0.8, 0.6]),
    sameAs: null,
    links: links.map((to) => ({ to: idOf(to), reason: "both about gardens" })),
  }));
  store.saveEntry({ ...entry, status: "done", result: store.applyDump(entry.id, plan) });
  return entry.id;
}
const idOf = (title: string) =>
  store.getGraph(null).nodes.find((node) => node.title === title)?.id ?? title;
const old = () => visits.news()?.back.map(({ node, beside }) => [node.title, beside.title]);

/** Leave, and come back after some time. */
function away(time: number): void {
  visits.leave();
  wait(time);
  visits.arrive();
}

test("only a long absence counts, from when they left", () => {
  visits.arrive();
  expect(visits.news()).toBeNull();
  wait(2 * DAY);
  away(3 * HOUR);
  expect([back, visits.news()]).toEqual([0, null]);
  wait(HOUR);
  const left = Date.now();
  away(4 * HOUR);
  expect(back).toBe(1);
  expect(visits.news()).toMatchObject({ since: left, isNew: true });
  // A short one after it changes nothing.
  away(HOUR);
  expect(visits.news()).toMatchObject({ since: left, isNew: false });
});

test("closing a window that was in the background is not a visit", () => {
  visits.arrive();
  visits.leave();
  const left = Date.now();
  wait(DAY);
  visits.leave();
  visits.close();
  const next = new Visits(store, () => back++);
  next.arrive();
  expect(next.news()).toMatchObject({ since: left });
});

test("old ideas that the last dumps were linked to come back once", () => {
  visits.arrive();
  dump({ tomatoes: [], barrel: [], podcast: [] });
  wait(10 * DAY);
  dump({ soup: ["tomatoes"], rain: ["barrel", "soup"] });
  away(DAY);
  expect(old()).toEqual([
    ["tomatoes", "soup"],
    ["barrel", "rain"],
  ]);
  expect(visits.news()!.back[0]!.reason).toBe("both about gardens");
  // They stay for this visit, and then make room for others.
  away(HOUR);
  expect(old()).toHaveLength(2);
  away(DAY);
  expect(old()).toEqual([]);
  away(31 * DAY);
  expect(old()).toHaveLength(2);
});

test("ideas of the last few days are not old", () => {
  visits.arrive();
  dump({ tomatoes: [] });
  wait(2 * DAY);
  dump({ soup: ["tomatoes"] });
  away(DAY);
  expect(old()).toEqual([]);
});

test("what is done, changed, linked by hand, or from a file does not come back", () => {
  visits.arrive();
  dump({ done: [], changed: [], byHand: [], gone: [], good: [] });
  dump({ page: [] }, "A page");
  wait(10 * DAY);
  dump({ soup: ["done", "changed", "gone", "good", "page"] });
  store.addEdge(idOf("byHand"), idOf("soup"), "");
  store.updateNode(idOf("done"), { kind: "todo", done: true });
  store.updateNode(idOf("changed"), { title: "changed" });
  away(DAY);
  expect(old()).toEqual([
    ["gone", "soup"],
    ["good", "soup"],
  ]);
  store.deleteNode(idOf("gone"));
  expect(old()).toEqual([["good", "soup"]]);
});

test("what was found and made since then is listed, and nothing from before", () => {
  visits.arrive();
  dump({ tomatoes: [], sums: [] });
  const node = (title: string) => store.getNode(idOf(title))!;
  const find = (sentence: string) => {
    store.addLook(node("tomatoes"), "", false);
    const finding = { text: sentence, sentence, title: "A page", address: "https://example.com/" };
    store.finishLook(store.nextLook()!.id, { searches: [], pages: [], findings: [finding] });
  };
  find("They like sun.");
  visits.leave();
  wait(5 * HOUR);
  find("They like acid soil.");
  store.addJob(node("sums"), "", "", true);
  store.finishJob(store.nextJob(false)!.id, { title: "The sum", result: "It is 12.", left: [] });
  store.addJob(node("tomatoes"), "", "", true);
  store.saveJob({ ...store.nextJob(false)!, status: "asking" });
  visits.arrive();
  const { found, made, asking } = visits.news()!;
  expect(found.map(({ findings }) => findings.map(({ text }) => text))).toEqual([
    ["They like acid soil."],
  ]);
  expect(made).toMatchObject([{ node: { title: "The sum" }, madeFor: "sums", spaceName: null }]);
  expect(asking).toMatchObject([{ node: { title: "tomatoes" } }]);
});

test("after an update, the last dump counts as the last visit", () => {
  const path = join(mkdtempSync(join(tmpdir(), "brain-")), "ideas.db");
  store.close();
  store = new BrainStore(path);
  dump({ tomatoes: [] });
  store.close();
  const database = new DatabaseSync(path);
  database.exec(`DROP TABLE visit; DROP TABLE brought_back;
    ALTER TABLE findings DROP COLUMN created_at; PRAGMA user_version = 8`);
  database.close();
  wait(DAY);
  store = new BrainStore(path);
  visits = new Visits(store, () => back++);
  visits.arrive();
  expect(visits.news()).toMatchObject({ since: START, found: [], made: [], back: [] });
});
