import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BrainStore } from "../../src/main/db";
import { findTopics } from "../../src/shared/topics";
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

describe("topics", () => {
  test("ideas that hang together become a topic, named after its center", () => {
    const { nodes, edges } = sample();
    const topics = findTopics({ nodes, edges });
    const title = (id: string) => nodes.find((node) => node.id === id)!.title;
    const names = topics.map(({ name }) => name);
    expect(names).toContain("One new recipe every Sunday");
    expect(names).toContain("Mornings are for making things");
    const garden = topics.find(({ name }) => name === "Grow tomatoes on the balcony")!;
    // One of its links leads to the soup, which hangs on the recipes.
    expect(garden.nodeIds.map(title)).toEqual(nodes.slice(0, 8).map((node) => node.title));
    expect(topics.flatMap(({ nodeIds }) => nodeIds).sort()).toEqual(nodes.map((n) => n.id).sort());
    const sizes = topics.map(({ nodeIds }) => nodeIds.length);
    expect(sizes).toEqual(sizes.toSorted((one, other) => other - one));
    expect(findTopics({ nodes, edges })).toEqual(topics);
  });

  test("an idea without links is in no topic", () => {
    const { nodes, edges } = sample();
    const [first] = nodes;
    const left = edges.filter(({ a, b }) => a !== first!.id && b !== first!.id);
    const found = findTopics({ nodes, edges: left }).flatMap(({ nodeIds }) => nodeIds);
    expect(found).not.toContain(first!.id);
    expect(findTopics({ nodes, edges: [] })).toEqual([]);
    expect(findTopics({ nodes: [], edges: [] })).toEqual([]);
  });

  // Saving the sample takes most of the time.
  test("a large graph is sorted quickly", { timeout: 30_000 }, () => {
    const graph = sample(2000);
    const start = performance.now();
    expect(findTopics(graph).length).toBeGreaterThan(50);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
