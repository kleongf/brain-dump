import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { findTopics, keepTopics, namePrompt, readName, Topics } from "../../src/main/graph/topics";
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

/** Ideas without links. Those with the same first letter are about the same. */
function meant(store: BrainStore, titles: string[], spaceId: string | null = null, first = 0) {
  const entry = store.addEntry("dump", spaceId, "Some words.");
  store.applyDump(
    entry.id,
    titles.map((title): PlannedIdea => ({
      key: title,
      kind: "idea",
      title,
      notes: [],
      due: null,
      passages: [{ start: 0, end: 4 }],
      vector: null,
      sameAs: null,
      links: [],
    })),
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
  test("ideas that hang together become a topic, with its center first", () => {
    const graph = sample();
    const { nodes } = graph;
    const topics = findTopics(nodes, pullsOf(graph));
    const title = (id: string) => nodes.find((node) => node.id === id)!.title;
    const centers = topics.map(([center]) => title(center!));
    expect(centers).toContain("One new recipe every Sunday");
    expect(centers).toContain("Mornings are for making things");
    const garden = topics[centers.indexOf("Grow tomatoes on the balcony")]!;
    // One of its links leads to the soup, which hangs on the recipes.
    expect(garden.map(title)).toEqual(nodes.slice(0, 8).map((node) => node.title));
    expect(topics.flat().sort()).toEqual(nodes.map(({ id }) => id).sort());
    const sizes = topics.map(({ length }) => length);
    expect(sizes).toEqual(sizes.toSorted((one, other) => other - one));
    expect(findTopics(nodes, pullsOf(graph))).toEqual(topics);
  });

  test("an idea that nothing pulls is in no topic", () => {
    const { nodes, edges } = sample();
    const [first] = nodes;
    const left = edges.filter(({ a, b }) => a !== first!.id && b !== first!.id);
    expect(findTopics(nodes, pullsOf({ edges: left })).flat()).not.toContain(first!.id);
    expect(findTopics(nodes, [])).toEqual([]);
    expect(findTopics([], [])).toEqual([]);
  });

  // Saving the sample takes most of the time.
  test("a large graph is sorted quickly", { timeout: 30_000 }, () => {
    const graph = sample(2000);
    const start = performance.now();
    expect(findTopics(graph.nodes, pullsOf(graph)).length).toBeGreaterThan(50);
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

  test("ideas of one dump need less in common", async () => {
    // 0.695 alike, which is not enough for ideas of different dumps.
    const vector = (own: number) => {
      const numbers = new Float32Array(256);
      numbers[0] = Math.sqrt(0.695);
      numbers[1 + own] = Math.sqrt(0.305);
      return numbers;
    };
    const sorted = async (dumps: string[][]) => {
      const store = new BrainStore(join(mkdtempSync(join(tmpdir(), "topics-")), "ideas.db"));
      const topics = new Topics(store, randomUUID);
      for (const titles of dumps) meant(store, titles);
      const { nodes } = store.getGraph(null);
      const id = (title: string) => nodes.find((node) => node.title === title)!.id;
      nodes.forEach((node, at) => topics.learn(node.id, vector(at)));
      store.addEdge(id("sound"), id("tune"), "");
      store.addEdge(id("episode"), id("photos"), "");
      await topics.sort(null);
      return namesIn(store);
    };
    expect(await sorted([["sound", "tune", "episode", "photos"]])).toEqual([
      "episode photos sound tune",
    ]);
    expect(
      (
        await sorted([
          ["sound", "tune"],
          ["episode", "photos"],
        ])
      ).toSorted(),
    ).toEqual(["episode photos", "sound tune"]);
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
