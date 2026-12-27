import { mkdtempSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import type { SpaceId } from "../../src/shared/types";

let store: BrainStore;
beforeEach(() => {
  store = new BrainStore(":memory:");
});

const plan = (title: string, more: Partial<PlannedIdea> = {}): PlannedIdea => ({
  key: title,
  kind: "idea",
  title,
  notes: [],
  due: null,
  about: null,
  passages: [{ start: 0, end: 4 }],
  vector: null,
  sameAs: null,
  links: [],
  ...more,
});

function dump(ideas: PlannedIdea[], spaceId: SpaceId = null, text = "Some words.") {
  const entry = store.addEntry("dump", spaceId, text);
  const result = store.applyDump(entry.id, ideas);
  store.saveEntry({ ...entry, status: "done", result });
  return { id: entry.id, result };
}

const titles = (spaceId: SpaceId = null) => store.getGraph(spaceId).nodes.map((n) => n.title);
const idOf = (title: string, spaceId: SpaceId = null) =>
  store.getGraph(spaceId).nodes.find((node) => node.title === title)!.id;

describe("dumps", () => {
  test("ideas of one dump can link to each other", () => {
    const { result } = dump([
      plan("tomatoes", { notes: ["six hours of sun"] }),
      plan("soup", { links: [{ to: "tomatoes", reason: "goes into it" }] }),
    ]);
    expect(result).toEqual({ added: 2, grown: 0, links: 1 });
    const { nodes, edges } = store.getGraph(null);
    expect(nodes[0]).toMatchObject({ mentions: 1, edited: false, place: null });
    expect(edges).toMatchObject([{ reason: "goes into it", by: "model" }]);
    expect(store.getPassages(nodes[0]!.id)).toMatchObject([{ start: 0, end: 4, text: "Some" }]);
  });

  test("the same idea grows, and undo takes back only what that dump brought", () => {
    dump([plan("tomatoes", { notes: ["small ones"] })]);
    const id = idOf("tomatoes");
    const again = dump([
      plan("tomatoes again", { sameAs: id, notes: ["Small ones", "a big pot"] }),
      plan("soup", { links: [{ to: "tomatoes again", reason: "goes into it" }] }),
    ]);
    expect(again.result).toEqual({ added: 1, grown: 1, links: 1 });
    expect(store.getNode(id)).toMatchObject({
      title: "tomatoes",
      mentions: 2,
      notes: [{ text: "small ones" }, { text: "a big pot" }],
    });

    expect(store.undoDump(again.id)).toBe(0);
    expect(titles()).toEqual(["tomatoes"]);
    expect(store.getNode(id)).toMatchObject({ mentions: 1, notes: [{ text: "small ones" }] });
    expect(store.getGraph(null).edges).toEqual([]);
    expect(store.searchWords(["pot"])).toEqual([]);
    expect(store.getEntry(again.id)).toMatchObject({ status: "undone", result: null });
  });

  test("undo leaves ideas that the user edited, or that came up again", () => {
    const first = dump([plan("edited"), plan("repeated"), plan("neither")]);
    store.updateNode(idOf("edited"), { title: "my own words" });
    dump([plan("again", { sameAs: idOf("repeated") })]);
    expect(store.undoDump(first.id)).toBe(2);
    expect(titles()).toEqual(["my own words", "repeated"]);
  });

  test("the model neither changes an edited idea nor redraws a deleted link", () => {
    dump([plan("one"), plan("two", { links: [{ to: "one", reason: "alike" }] })]);
    const [one, two] = [idOf("one"), idOf("two")];
    store.updateNode(one, { notes: [{ text: "mine" }] });
    store.deleteEdge(store.getGraph(null).edges[0]!.id);
    const { result } = dump([
      plan("one more", { sameAs: one }),
      plan("bridge", { sameAs: two, links: [{ to: one, reason: "alike" }] }),
    ]);
    expect(result).toEqual({ added: 1, grown: 1, links: 0 });
    expect(store.getNode(one)!.notes).toMatchObject([{ text: "mine" }]);
    // The user can still draw it.
    expect(store.addEdge(one, two, "I say so")).toBe(true);
  });

  test("a plan that no longer fits leaves out what is gone", () => {
    dump([plan("old")]);
    const old = idOf("old");
    store.deleteNode(old);
    const links = [{ to: old, reason: "alike" }];
    expect(dump([plan("new", { sameAs: old, links })]).result).toEqual({
      added: 1,
      grown: 0,
      links: 0,
    });
  });
});

describe("spaces", () => {
  test("deleting one moves what is in it to the overall graph", () => {
    const space = store.createSpace("Garden");
    dump([plan("tomatoes")], space.id);
    expect(titles()).toEqual([]);
    store.deleteSpace(space.id);
    expect(titles()).toEqual(["tomatoes"]);
    expect(store.listEntries(null)).toHaveLength(1);
  });

  test("ideas that move together keep their links, and lose the others", () => {
    const space = store.createSpace("Garden");
    const link = (to: string) => [{ to, reason: "alike" }];
    dump([plan("a"), plan("b", { links: link("a") }), plan("c", { links: link("b") })]);
    const moved = store.moveNodes([idOf("a"), idOf("b")], space.id);
    expect(moved).toMatchObject({ ideas: 2, links: 1, left: new Set([null]) });
    expect(titles(space.id)).toEqual(["a", "b"]);
    expect(store.getGraph(space.id).edges).toHaveLength(1);
    expect(store.getGraph(null)).toMatchObject({ nodes: [{ title: "c" }], edges: [] });
    expect(store.addEdge(idOf("a", space.id), idOf("c"), "")).toBe(false);
  });

  test("undoing a move brings back links and places, but not what was deleted since", () => {
    const space = store.createSpace("Garden");
    const link = (to: string) => [{ to, reason: `like ${to}` }];
    dump([plan("a"), plan("b", { links: link("a") }), plan("c", { links: link("b") })]);
    const before = store.getGraph(null);
    store.savePlaces({ [idOf("b")]: [1, 2, 3] });
    const first = store.moveNodes([idOf("b")], space.id);
    expect(first).toMatchObject({ ideas: 1, links: 2 });
    dump([plan("d", { links: [{ to: idOf("b", space.id), reason: "new there" }] })], space.id);
    expect(store.undoMove(first.id)).toEqual(new Set([null, space.id]));
    const reasons = ({ edges }: { edges: { reason: string }[] }) => edges.map((e) => e.reason);
    expect(reasons(store.getGraph(null)).sort()).toEqual(reasons(before).sort());
    expect(store.getNode(idOf("b"))!.place).toEqual([1, 2, 3]);
    expect(store.getGraph(space.id)).toMatchObject({ nodes: [{ title: "d" }], edges: [] });
    expect(() => store.undoMove(first.id)).toThrow("can’t be undone");

    const second = store.moveNodes([idOf("a"), idOf("b")], space.id);
    store.deleteNode(idOf("a", space.id));
    store.undoMove(second.id);
    expect(titles()).toEqual(["b", "c"]);
    expect(reasons(store.getGraph(null))).toEqual(["like b"]);
  });

  test("a link that only helps is still one after a move and back", () => {
    const space = store.createSpace("Garden");
    dump([plan("a"), plan("b", { links: [{ to: "a", reason: "alike" }] })]);
    dump([plan("c", { links: [{ to: idOf("a"), reason: "for it", helps: true }] })]);
    const helping = (spaceId: string | null) => {
      const ids = store.listHelping(spaceId);
      return store.getGraph(spaceId).edges.flatMap((e) => (ids.includes(e.id) ? [e.reason] : []));
    };
    expect(helping(null)).toEqual(["for it"]);
    const { id } = store.moveNodes([idOf("a")], space.id);
    expect(store.addLinks(idOf("c"), null, [{ to: idOf("b"), reason: "too", helps: true }])).toBe(
      1,
    );
    expect([helping(null), helping(space.id)]).toEqual([["too"], []]);
    store.undoMove(id);
    expect(store.getGraph(null).edges).toHaveLength(3);
    expect(helping(null).sort()).toEqual(["for it", "too"]);
  });

  test("an idea whose space is gone comes back to the overall graph", () => {
    const [from, to] = [store.createSpace("From"), store.createSpace("To")];
    dump([plan("a")], from.id);
    const { id } = store.moveNodes([idOf("a", from.id)], to.id);
    store.deleteSpace(from.id);
    store.undoMove(id);
    expect(titles()).toEqual(["a"]);
  });

  test("todos that are due are counted for each space", () => {
    const space = store.createSpace("Garden");
    const todo = (title: string, due: string | null) => plan(title, { kind: "todo", due });
    dump([todo("late", "2026-12-01"), todo("today", "2026-12-25"), todo("done", "2026-12-01")]);
    dump([todo("soon", "2026-12-26"), todo("some day", null)], space.id);
    store.updateNode(idOf("done"), { done: true });
    expect(store.countDue("2026-12-25")).toEqual([{ spaceId: null, count: 2 }]);
    expect(store.countDue("2026-12-26")).toContainEqual({ spaceId: space.id, count: 1 });
  });
});

describe("finding", () => {
  test("words are found by their stem and their start, in one space or in all", () => {
    const space = store.createSpace("Garden");
    dump([plan("Grow tomatoes", { notes: ["on the balcony"] })], space.id);
    dump([plan("Tomato soup")]);
    expect(store.searchWords(["tomato"])).toHaveLength(2);
    expect(store.searchWords(["tomato"], null)).toEqual([idOf("Tomato soup")]);
    expect(store.searchWords(["balc"], space.id)).toHaveLength(1);
    expect(store.searchWords(['"', "NEAR("])).toEqual([]);
  });

  test("a whole word is found before the start of a longer one", () => {
    const titles = Array.from({ length: 200 }, (_, index) => `Swap seedlings ${199 - index}`);
    dump(titles.map((title) => plan(title)));
    expect(store.searchWords(["swap", "seedlings", "1"])[0]).toBe(idOf("Swap seedlings 1"));
    const space = store.createSpace("Garden");
    expect(store.withTitle("swap SEEDLINGS 19")).toEqual([idOf("Swap seedlings 19")]);
    expect(store.withTitle("Swap seedlings 19", space.id)).toEqual([]);
  });

  test("vectors survive being saved, and go when an idea is rewritten", () => {
    dump([plan("one", { vector: Float32Array.of(0.6, 0.8) }), plan("two")]);
    const vector = store.getVectors(null)[0]!.vector;
    expect([...vector]).toEqual([...Float32Array.of(0.6, 0.8)]);
    expect(store.withoutVector(9).map(({ title }) => title)).toEqual(["two"]);
    store.updateNode(idOf("one"), { title: "other" });
    expect(store.withoutVector(9)).toHaveLength(2);
  });

  test("what an idea is about stays when it is rewritten, and is learned later if it was not known", () => {
    dump([plan("tune", { about: "Podcast" }), plan("photos")]);
    const [tune, photos] = [idOf("tune"), idOf("photos")];
    const again = (sameAs: string, about: string) => dump([plan("", { sameAs, about })]);
    for (const id of [tune, photos]) store.saveTopicVector(id, Float32Array.of(1));
    again(tune, "Music");
    again(photos, "My aunt");
    expect([tune, photos].map((id) => store.getNode(id)!.about)).toEqual(["Podcast", "My aunt"]);
    // Read again, now that there is more to know.
    expect(store.withoutTopicVector(9).map(({ id }) => id)).toEqual([photos]);
    store.updateNode(tune, { title: "song" });
    expect(store.getNode(tune)!.about).toBe("Podcast");
    expect(store.withoutTopicVector(9).map(({ id }) => id)).toEqual([tune, photos]);
  });

  test("ideas about one thing are found in their space", () => {
    const space = store.createSpace("Podcast");
    dump([plan("blankets", { about: "Podcast" }), plan("dentist", { about: "Dentist" })]);
    dump([plan("tune", { about: "Podcast" })], space.id);
    expect(store.idsAbout("podcast", null)).toEqual([idOf("blankets")]);
  });

  test("where ideas lie is remembered", () => {
    dump([plan("one")]);
    store.savePlaces({ [idOf("one")]: [1, -2.5, 3], gone: [0, 0, 0] });
    expect(store.getNode(idOf("one"))!.place).toEqual([1, -2.5, 3]);
  });
});

test("after a crash, dumps wait again and questions do not", () => {
  const path = join(mkdtempSync(join(tmpdir(), "ideas-")), "ideas.db");
  const before = new BrainStore(path);
  const working = before.addEntry("dump", null, "one");
  before.saveEntry({ ...working, status: "working" });
  const question = before.addEntry("question", null, "two?");
  before.close();
  const after = new BrainStore(path);
  expect(after.nextEntry("dump")?.id).toBe(working.id);
  expect(after.getEntry(question.id)?.status).toBe("stopped");
  after.close();
});

const WITHOUT_LOOKS = `
  ALTER TABLE edges DROP COLUMN helps;
  DROP TABLE jobs; DROP TABLE making;
  DROP TABLE findings; DROP TABLE looks; DROP TABLE look_off; DROP TRIGGER nodes_removed_findings;
  DROP TABLE findings_fts;`;

test("ideas from the first version stay, and get topics and new places", () => {
  const path = join(mkdtempSync(join(tmpdir(), "brain-")), "ideas.db");
  store = new BrainStore(path);
  dump([plan("a"), plan("b", { links: [{ to: "a", reason: "like a" }] })]);
  store.savePlaces({ [store.getGraph(null).nodes[0]!.id]: [1, 2, 3] });
  store.close();
  const db = new DatabaseSync(path);
  // As it was in 0.1.1.
  db.exec(
    `${WITHOUT_LOOKS} DROP TABLE alike; DROP TABLE topic_vectors; DROP TABLE topic_nodes; DROP TABLE topics;
     ALTER TABLE nodes DROP COLUMN about; PRAGMA user_version = 2`,
  );
  db.close();
  store = new BrainStore(path);
  const { nodes, edges, topics } = store.getGraph(null);
  expect(nodes.map(({ title, place }) => [title, place])).toEqual([
    ["a", null],
    ["b", null],
  ]);
  expect(edges).toHaveLength(1);
  expect(topics).toEqual([]);
  store.close();
});

test("ideas from version 0.1.2 stay in their topics, and new ones say what they are about", () => {
  const path = join(mkdtempSync(join(tmpdir(), "brain-")), "ideas.db");
  store = new BrainStore(path);
  dump([plan("a"), plan("b")]);
  const ids = store.getGraph(null).nodes.map(({ id }) => id);
  store.saveTopics(null, [{ id: "one", name: "Letters", namedFor: 2, nodeIds: ids }]);
  store.savePlaces({ [ids[0]!]: [1, 2, 3] });
  store.close();
  const db = new DatabaseSync(path);
  db.exec(
    `${WITHOUT_LOOKS} DROP TABLE alike; ALTER TABLE nodes DROP COLUMN about; PRAGMA user_version = 3`,
  );
  db.close();
  store = new BrainStore(path);
  // Nobody asked yet what the old ones are about.
  const old = store.dumpWithoutAbouts()!;
  expect(old).toMatchObject({ text: "Some words.", ideas: [{ title: "a" }, { title: "b" }] });
  store.saveAbouts([
    { id: ids[1]!, about: "Bees" },
    { id: ids[0]!, about: null },
  ]);
  expect(store.dumpWithoutAbouts()).toBeNull();
  expect(store.searchWords(["bees"])).toEqual([ids[1]]);
  dump([plan("c", { about: "The alphabet" }), plan("d")]);
  expect(store.dumpWithoutAbouts()).toBeNull();
  const { nodes, topics } = store.getGraph(null);
  expect(nodes.map(({ about }) => about)).toEqual([null, "Bees", "The alphabet", null]);
  expect(nodes[0]!.place).toEqual([1, 2, 3]);
  // Its name comes from a time when topics were found in another way.
  expect(topics).toEqual([{ id: "one", name: "a", nodeIds: ids }]);
  store.close();
});

test("ideas from a newer version of the app are left alone", () => {
  const folder = mkdtempSync(join(tmpdir(), "ideas-"));
  const path = join(folder, "ideas.db");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA user_version = 99");
  db.close();
  expect(() => new BrainStore(path)).toThrow("newer version");
  expect(readdirSync(folder)).toContain("ideas.db");
});

describe("looking things up", () => {
  const words = ({ title }: { title: string }) => title;
  const fact = (sentence: string) => ({
    text: `So: ${sentence}`,
    sentence,
    title: "A page",
    address: "https://example.com/",
  });
  const finish = (id: string, ...sentences: string[]) =>
    store.finishLook(id, { searches: ["words"], pages: [], findings: sentences.map(fact) });

  test("an idea comes once, until it says something else", () => {
    const { id } = dump([plan("tomatoes")]);
    expect(store.addLooksFor(id, words)).toBe(1);
    finish(store.nextLook()!.id);
    expect(store.addLooksFor(id, words)).toBe(0);
    store.updateNode(store.getGraph(null).nodes[0]!.id, { title: "red tomatoes" });
    expect(store.addLooksFor(id, words)).toBe(1);
  });

  test("what the user asks for goes first", () => {
    const { id } = dump([plan("a"), plan("b")]);
    store.addLooksFor(id, words);
    store.addLook(store.getGraph(null).nodes[1]!, "b", false);
    expect(store.nextLook()).toMatchObject({ title: "b", alone: false });
    expect(store.listLooks(null)).toHaveLength(2);
  });

  test("findings stay apart from notes, and those taken out do not come back", () => {
    dump([plan("tomatoes")]);
    const node = store.getGraph(null).nodes[0]!;
    const lookAgain = (...sentences: string[]) => {
      store.addLook(node, "tomatoes", false);
      const { id } = store.nextLook()!;
      finish(id, ...sentences);
      return id;
    };
    const first = lookAgain("They like acid soil.", "They like sun.");
    const before = store.getNode(node.id)!;
    expect(before).toMatchObject({ notes: [], edited: false });
    expect(store.searchFindings(["acid"])).toEqual([node.id]);
    expect(store.searchWords(["acid"])).toEqual([]);
    store.deleteFinding(before.findings[0]!.id);
    expect(store.searchFindings(["acid"])).toEqual([]);
    lookAgain("They like acid soil.", "They like coffee.");
    const told = () => store.getNode(node.id)!.findings.map(({ sentence }) => sentence);
    expect(told()).toEqual(["They like sun.", "They like coffee."]);
    // It should not be told in other words either.
    expect(store.knownFor(node.id)).toContain("So: They like acid soil.");
    store.undoLook(first);
    expect(told()).toEqual(["They like coffee."]);
    expect(store.getLook(first)).toMatchObject({ status: "undone" });
    // The log stays, because it says what was sent to the web.
    store.deleteNode(node.id);
    expect(store.listLooks(null)).toHaveLength(2);
    expect(store.searchFindings(["coffee"])).toEqual([]);
  });

  test("it is on after an update, also where it was never turned on", () => {
    const folder = mkdtempSync(join(tmpdir(), "ideas-"));
    const path = join(folder, "ideas.db");
    new BrainStore(path).close();
    const before = new DatabaseSync(path);
    before.exec(`
      DROP TABLE look_off; DROP TABLE jobs; DROP TABLE making;
      ALTER TABLE edges DROP COLUMN helps;
      CREATE TABLE look_alone (space TEXT PRIMARY KEY) STRICT;
      PRAGMA user_version = 6;
    `);
    before.close();
    const after = new BrainStore(path);
    expect(after.looksAlone(null)).toBe(true);
    expect(after.getMaking(null)).toEqual({ alone: true, auto: true });
    expect(after.looksAlone(after.createSpace("Garden").id)).toBe(true);
    after.close();
  });

  test("turned off, a space forgets what was waiting, except what the user asked for", () => {
    const space = store.createSpace("Garden");
    const here = dump([plan("a"), plan("b")], space.id);
    store.addLooksFor(here.id, words);
    store.addLooksFor(dump([plan("c")]).id, words);
    store.addLook(store.getGraph(space.id).nodes[1]!, "b", false);
    store.setLookAlone(space.id, false);
    expect([store.looksAlone(space.id), store.looksAlone(null)]).toEqual([false, true]);
    expect(store.listLooks(space.id).map(({ title }) => title)).toEqual(["b"]);
    expect(store.listLooks(null)).toHaveLength(1);
  });
});
