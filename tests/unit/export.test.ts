import { describe, expect, test } from "vitest";
import { exportGraph } from "../../src/main/export";
import type { ExportOptions, Graph, GraphNode, Passage } from "../../src/shared/types";

const node = (id: string, title: string, more: Partial<GraphNode> = {}): GraphNode => ({
  id,
  spaceId: null,
  kind: "idea",
  title,
  about: null,
  address: null,
  notes: [],
  findings: [],
  done: false,
  due: null,
  mentions: 1,
  edited: false,
  place: [1, 2, 3],
  createdAt: Date.UTC(2026, 11, 20),
  updatedAt: Date.UTC(2026, 11, 21),
  ...more,
});

const graph: Graph = {
  nodes: [
    node("t", "Grow tomatoes", {
      mentions: 3,
      notes: [
        { id: "1", text: "Six hours of sun" },
        { id: "2", text: "Two\nlines" },
      ],
    }),
    node("p", "Buy pots", { kind: "todo", due: "2026-12-31" }),
    node("s", "Tomato soup"),
    node("q", "Why is the sky blue?", { kind: "question" }),
    node("d", "Call Mara", { about: "Flat in Lisbon", kind: "todo", done: true }),
    node("n", "Fix the bike", { about: "Bike", kind: "todo" }),
  ],
  edges: [
    { id: "1", a: "p", b: "t", reason: "needed for it", by: "model" },
    { id: "2", a: "s", b: "t", reason: "", by: "user" },
  ],
  topics: [{ id: "1", name: "Balcony garden", nodeIds: ["t", "p", "s"] }],
};
const passages = (id: string): Passage[] => [
  { entryId: "e", start: 0, end: 9, text: `so, ${id}\nand more` },
];
const now = new Date(2026, 11, 25, 9);
const write = (options: Partial<ExportOptions> = {}, from = graph) =>
  exportGraph(
    "My garden",
    from,
    passages,
    { format: "markdown", originals: false, nodeIds: null, ...options },
    now,
  );

describe("Markdown", () => {
  test("has todos, topics, notes, and each link once with its reason", () => {
    const { text, fileName, tokens } = write();
    expect(fileName).toBe("My garden.md");
    expect(tokens).toBeGreaterThan(100);
    expect(text).toBe(`# My garden

6 ideas and 2 links, exported from Brain Dump on 2026-12-25. These are one person’s brain dumps, which a small language model sorted into ideas. Each link is listed once, under the first of its two ideas.

## Open todos

- [ ] 2. Buy pots (due 2026-12-31)
- [ ] 6. Fix the bike

## Topic: Balcony garden

### 1. Grow tomatoes (came up 3 times)
- Six hours of sun
- Two
  lines
- Linked to 2. Buy pots (needed for it)
- Linked to 3. Tomato soup

### 2. Buy pots (todo, due 2026-12-31)

### 3. Tomato soup

## Other ideas

### 4. Why is the sky blue? (question)

### 5. Call Mara (todo, about Flat in Lisbon, done)

### 6. Fix the bike (todo)
`);
  });

  test("can have the original words, and only some of the ideas", () => {
    const { text } = write({ originals: true, nodeIds: ["s", "q"] });
    expect(text).toContain("2 ideas and 0 links");
    expect(text).toContain("## Ideas\n\n### 1. Tomato soup\n\n> so, s\n> and more\n\n### 2. Why");
    expect(text).not.toContain("Linked to");
    expect(text).not.toContain("Open todos");
  });
});

test("JSON has the same with IDs and dates, and nothing about the app's insides", () => {
  const { text, fileName } = write({ format: "json", originals: true });
  expect(fileName).toBe("My garden.json");
  const content = JSON.parse(text) as Record<string, unknown>;
  expect(content).toMatchObject({
    format: "brain-dump",
    version: 1,
    name: "My garden",
    exportedAt: now.toISOString(),
    topics: [{ name: "Balcony garden", ideas: ["t", "p", "s"] }],
    links: [
      { a: "p", b: "t", reason: "needed for it", by: "model" },
      { a: "s", b: "t", reason: "", by: "user" },
    ],
  });
  expect((content.ideas as unknown[])[4]).toMatchObject({ about: "Flat in Lisbon" });
  expect((content.ideas as unknown[])[0]).toEqual({
    id: "t",
    kind: "idea",
    title: "Grow tomatoes",
    notes: ["Six hours of sun", "Two\nlines"],
    mentions: 3,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
    originals: ["so, t\nand more"],
  });
  expect((content.ideas as unknown[])[1]).toMatchObject({ done: false, due: "2026-12-31" });
});

test("an empty graph can still be written down", () => {
  expect(write({}, { nodes: [], edges: [], topics: [] }).text).toContain("0 ideas and 0 links");
});
