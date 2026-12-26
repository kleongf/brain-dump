import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BrainStore, type PlannedIdea, type PlannedLink } from "../../src/main/db";
import {
  findTopics,
  keepTopics,
  namePrompt,
  readName,
  sharedAbout,
  Topics,
} from "../../src/main/graph/topics";
import type { Graph } from "../../src/shared/types";
import { seed } from "../app/sample";

function sample(ideas?: number): Graph {
  const folder = mkdtempSync(join(tmpdir(), "topics-"));
  seed(folder, ideas);
  const store = new BrainStore(join(folder, "ideas.db"));
  const graph = store.getGraph(null);
  store.close();
  return graph;
}
const pullsOf = ({ edges }: Pick<Graph, "edges">) =>
  edges.map(({ a, b }) => ({ a, b, strength: 1 }));

/** Two of these with the same axis are 0.85 alike, and others not at all. */
function pointing(axis: number, own: number): Float32Array {
  const vector = new Float32Array(256);
  // The rest is spread out, and different for each.
  for (let at = 30; at < 256; at++) vector[at] = Math.sin((at * 7919 + 1) * (own + 1) * 0.7311);
  const rest = Math.hypot(...vector);
  for (let at = 30; at < 256; at++) vector[at]! *= Math.sqrt(0.15) / rest;
  vector[axis] = Math.sqrt(0.85);
  return vector;
}

const idea = (title: string, links: PlannedLink[] = []): PlannedIdea => ({
  key: title,
  kind: "idea",
  title,
  notes: [],
  due: null,
  about: null,
  passages: [{ start: 0, end: 4 }],
  vector: null,
  sameAs: null,
  links,
});

/** Ideas without links. Those with the same first letter are about the same. */
function meant(store: BrainStore, titles: string[], spaceId: string | null = null, first = 0) {
  const entry = store.addEntry("dump", spaceId, "Some words.");
  store.applyDump(
    entry.id,
    titles.map((title) => idea(title)),
  );
  for (const { id, title } of store.getGraph(spaceId).nodes.slice(-titles.length)) {
    const own = first + titles.indexOf(title);
    store.saveTopicVector(id, pointing(title.charCodeAt(0) - 97, 30 + own));
  }
}
const namesIn = (store: BrainStore, spaceId: string | null = null) => {
  const { nodes, topics } = store.getGraph(spaceId);
  const title = (id: string) => nodes.find((node) => node.id === id)!.title;
  return topics.map(({ nodeIds }) => nodeIds.map(title).sort().join(" "));
};

describe("finding topics", () => {
  test("ideas that hang together become a topic, with its center first", async () => {
    const graph = sample();
    const { nodes } = graph;
    const topics = await findTopics(nodes, pullsOf(graph));
    const title = (id: string) => nodes.find((node) => node.id === id)!.title;
    const centers = topics.map(([center]) => title(center!));
    expect(centers).toContain("One new recipe every Sunday");
    expect(centers).toContain("Mornings are for making things");
    const garden = topics[centers.indexOf("Grow tomatoes on the balcony")]!;
    // One of its links leads to the soup, which hangs on the recipes. The herbs
    // are only linked to the bench, so the two are a topic of their own.
    const ofGarden = nodes.slice(0, 8).map((node) => node.title);
    expect(garden.map(title)).toEqual(ofGarden.filter((name) => !/Herbs|bench/.test(name)));
    expect(topics.flat().sort()).toEqual(nodes.map(({ id }) => id).sort());
    const sizes = topics.map(({ length }) => length);
    expect(sizes).toEqual(sizes.toSorted((one, other) => other - one));
    expect(await findTopics(nodes, pullsOf(graph))).toEqual(topics);
  });

  test("an idea that nothing pulls is in no topic", async () => {
    const { nodes, edges } = sample();
    const [first] = nodes;
    const left = edges.filter(({ a, b }) => a !== first!.id && b !== first!.id);
    expect((await findTopics(nodes, pullsOf({ edges: left }))).flat()).not.toContain(first!.id);
    expect(await findTopics(nodes, [])).toEqual([]);
    expect(await findTopics([], [])).toEqual([]);
  });

  // Saving the sample takes most of the time.
  test("a large graph is sorted quickly", { timeout: 30_000 }, async () => {
    const graph = sample(2000);
    const start = performance.now();
    expect((await findTopics(graph.nodes, pullsOf(graph))).length).toBeGreaterThan(50);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("a topic that is still much the same keeps its name", () => {
    const old = { id: "old", name: "Garden", namedFor: 4, nodeIds: ["a", "b", "c", "d"] };
    const fresh = () => "new";
    expect(keepTopics([["b", "a", "c", "e", "f"]], [old], fresh)).toEqual([
      { ...old, nodeIds: ["b", "a", "c", "e", "f"] },
    ]);
    // It fell apart, and the larger half goes on.
    const [one, other] = keepTopics(
      [
        ["a", "x"],
        ["b", "c", "d"],
      ],
      [old],
      fresh,
    );
    expect([one!.id, other!.id]).toEqual(["new", "old"]);
    expect(one!.name).toBeNull();
    expect(keepTopics([["a", "x"]], [old], fresh)[0]!.id).toBe("new");
  });
});

describe("the topics of a space", () => {
  test("ideas that mean something alike are together without any links", async () => {
    const store = new BrainStore(":memory:");
    const topics = new Topics(store, randomUUID);
    meant(store, ["a1", "b1", "a2", "b2", "a3", "c1"]);
    await topics.sort(null);
    expect(namesIn(store)).toEqual(["a1 a2 a3", "b1 b2"]);
    const [first] = store.getTopics(null);

    // Later ones are compared with those that were there.
    meant(store, ["a4", "c2"], null, 100);
    await topics.sort(null);
    expect(namesIn(store)).toEqual(["a1 a2 a3 a4", "b1 b2", "c1 c2"]);
    expect(store.getTopics(null)[0]!.id).toBe(first!.id);

    // One that was rewritten goes where it belongs now.
    const changed = store.getGraph(null).nodes.find(({ title }) => title === "a1")!;
    topics.learn(changed.id, pointing(1, 200));
    await topics.sort(null);
    expect(namesIn(store)).toEqual(["a1 b1 b2", "a2 a3 a4", "c1 c2"]);

    // Moved ideas are compared with those in their new space, and spaces do not mix.
    const space = store.createSpace("Other");
    meant(store, ["b7", "b8"], space.id, 210);
    store.moveNodes([changed.id], space.id);
    await Promise.all([topics.sort(null), topics.sort(space.id)]);
    expect(namesIn(store)).toEqual(["a2 a3 a4", "b1 b2", "c1 c2"]);
    expect(namesIn(store, space.id)).toEqual(["a1 b7 b8"]);
    store.deleteSpace(space.id);
    await topics.sort(null);
    expect(namesIn(store)[0]).toBe("a1 b1 b2 b7 b8");
  });

  test("a link that says that one idea helps with another does not join their topics", async () => {
    const sorted = async (helps: boolean) => {
      const store = new BrainStore(":memory:");
      const to = (title: string) => ({ to: title, reason: "" });
      const { id } = store.addEntry("dump", null, "Some words.");
      store.applyDump(id, [
        idea("a1"),
        idea("a2", [to("a1")]),
        idea("a3", [to("a1")]),
        idea("b1", [{ ...to("a1"), helps }]),
        idea("b2", [to("b1"), { ...to("a2"), helps }]),
        idea("b3", [to("b1"), { ...to("a3"), helps }]),
      ]);
      await new Topics(store, randomUUID).sort(null);
      expect(store.getGraph(null).edges).toHaveLength(7);
      return namesIn(store);
    };
    expect(await sorted(true)).toEqual(["a1 a2 a3", "b1 b2 b3"]);
    expect(await sorted(false)).toEqual(["a1 a2 a3 b1 b2 b3"]);
  });

  test("ideas are compared only once, also after a restart", async () => {
    const store = new BrainStore(":memory:");
    meant(store, ["a1", "b1", "a2", "b2", "a3"]);
    await new Topics(store, randomUUID).sort(null);
    expect(store.listNotCompared(null)).toEqual([]);
    const alike = store.getAlike(null);
    expect(alike.map(({ others }) => others.length / 2)).toEqual([0, 0, 1, 1, 2]);

    const topics = new Topics(store, randomUUID);
    meant(store, ["a4"], null, 100);
    await topics.sort(null);
    expect(namesIn(store)).toEqual(["a1 a2 a3 a4", "b1 b2"]);
    expect(store.getAlike(null).slice(0, 5)).toEqual(alike);
  });

  test("ideas can change or go while they are sorted", async () => {
    const store = new BrainStore(":memory:");
    const topics = new Topics(store, randomUUID);
    const names = Array.from({ length: 300 }, (_, index) => `${"abc"[index % 3]}${index}`);
    meant(store, names);
    const sorting = topics.sort(null);
    const idOf = (name: string) =>
      store.getGraph(null).nodes.find(({ title }) => title === name)!.id;
    const [gone, changed, moved] = ["a0", "a3", "a6"].map(idOf);
    const space = store.createSpace("Other");
    await new Promise((resolve) => setImmediate(resolve));
    store.deleteNode(gone!);
    topics.learn(changed!, pointing(1, 400));
    store.moveNodes([moved!], space.id);
    await sorting;
    await topics.sort(null);
    const sizes = namesIn(store).map((names) => names.split(" ").length);
    expect(sizes).toEqual([101, 100, 97]);
    expect(namesIn(store)[0]).toMatch(/^a3 b1 /);
  });

  test("two thousand ideas are compared while the app goes on", { timeout: 30_000 }, async () => {
    const store = new BrainStore(":memory:");
    const titles = Array.from(
      { length: 2000 },
      (_, index) => `${String.fromCharCode(97 + (index % 20))}${index}`,
    );
    for (let at = 0; at < titles.length; at += 200)
      meant(store, titles.slice(at, at + 200), null, at);
    const topics = new Topics(store, randomUUID);
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 1);
    const start = performance.now();
    await topics.sort(null);
    const took = performance.now() - start;
    clearInterval(beat);
    console.log(`2,000 ideas: ${Math.round(took)} ms, longest pause ${Math.round(longest)} ms`);
    expect(took).toBeLessThan(6000);
    // Those with the same letter are together. Some letters may have more than one topic.
    const letters = namesIn(store).map((names) => new Set(names.replace(/[^a-z]/g, "")).size);
    expect(Math.max(...letters)).toBe(1);
    expect(letters.length).toBeLessThan(40);
  });

  test("names are asked for once, and again when a topic has doubled", async () => {
    const store = new BrainStore(":memory:");
    const topics = new Topics(store, randomUUID);
    meant(store, ["a1", "a2", "a3", "b1", "b2"]);
    await topics.sort(null);
    const wanted = store.topicToName(3)!;
    expect(wanted.titles.toSorted()).toEqual(["a1", "a2", "a3"]);
    expect(store.getGraph(null).topics[0]!.name).toBe(wanted.titles[0]);
    store.nameTopic(wanted.id, "Letters", 3);
    expect(store.getGraph(null).topics[0]!.name).toBe("Letters");
    expect(store.topicToName(3)).toBeNull();

    meant(store, ["a4", "a5"], null, 100);
    await topics.sort(null);
    expect(store.topicToName(3)).toBeNull();
    meant(store, ["a6", "b3"], null, 110);
    await topics.sort(null);
    expect(store.topicToName(3)!.id).toBe(wanted.id);
    store.nameTopic(wanted.id, "Letters", 6);

    // The same name twice would say nothing.
    const other = store.topicToName(3)!;
    store.nameTopic(other.id, "letters", 3);
    expect(store.topicToName(3)).toBeNull();
    expect(store.getGraph(null).topics.map(({ name }) => name)).toEqual([
      "Letters",
      other.titles[0],
    ]);
  });
});

test("what most ideas of a topic are about is its name", () => {
  expect(sharedAbout(["Podcast", null, "podcast", "Tune", "podcast"])).toBe("podcast");
  expect(sharedAbout(["Podcast", "Tune"])).toBeNull();
  expect(sharedAbout([null, null, "Tune"])).toBeNull();
});

test("a name is short, and nothing but a name", () => {
  expect(readName("Balcony garden")).toBe("Balcony garden");
  expect(readName('Name: "slow cooking."\nBecause they')).toBe("Slow cooking");
  expect(readName("**Trip to Lisbon (May)**")).toBe("Trip to Lisbon (May)");
  expect(readName("  \n")).toBeNull();
  expect(readName("These ideas are all about growing plants on a balcony")).toBeNull();
  const [, { content }] = namePrompt(
    Array.from({ length: 50 }, (_, index) => `Idea\n${index}`),
  ) as [unknown, { content: string }];
  expect(content).toMatch(/^The group:\n- Idea 0\n/);
  expect(content.split("\n")).toHaveLength(26);
});
