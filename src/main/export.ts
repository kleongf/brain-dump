import { dayOf } from "@shared/days";
import type { ExportOptions, ExportPreview, Graph, GraphNode, Passage, Topic } from "@shared/types";
import { estimateTokens } from "./llm";

interface Content extends Pick<Graph, "nodes" | "edges"> {
  name: string;
  /** Every idea is in exactly one of them. The rest have no name. */
  topics: { name: string | null; nodes: GraphNode[] }[];
  /** Word for word, or null if they are left out. */
  originals: ((nodeId: string) => Passage[]) | null;
  now: Date;
}

/** Write a graph down for a person or for another model to read. */
export function exportGraph(
  name: string,
  graph: Graph,
  passages: (nodeId: string) => Passage[],
  { format, originals, nodeIds }: ExportOptions,
  now = new Date(),
): ExportPreview {
  const wanted = nodeIds && new Set(nodeIds);
  const nodes = graph.nodes.filter(({ id }) => !wanted || wanted.has(id));
  const ids = new Set(nodes.map(({ id }) => id));
  const edges = graph.edges.filter(({ a, b }) => ids.has(a) && ids.has(b));
  const content: Content = {
    name,
    nodes,
    edges,
    topics: sortIntoTopics(nodes, graph.topics),
    originals: originals ? passages : null,
    now,
  };
  const text = format === "json" ? toJson(content) : toMarkdown(content);
  const extension = format === "json" ? "json" : "md";
  return { text, tokens: estimateTokens(text), fileName: `${name}.${extension}` };
}

function sortIntoTopics(all: GraphNode[], found: Topic[]): Content["topics"] {
  const byId = new Map(all.map((node) => [node.id, node]));
  const topics = found
    .map(({ name, nodeIds }) => ({ name, nodes: nodeIds.flatMap((id) => byId.get(id) ?? []) }))
    .filter(({ nodes }) => nodes.length > 1);
  const sorted = new Set(topics.flatMap(({ nodes }) => nodes));
  const rest = all.filter((node) => !sorted.has(node));
  return rest.length ? [...topics, { name: null, nodes: rest }] : topics;
}

// ── Markdown ──────────────────────────────────────────

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Ideas have numbers, because models follow "3. Tomato soup" more surely than
 * a long ID, and it takes fewer tokens.
 */
function toMarkdown({ name, nodes, edges, topics, originals, now }: Content): string {
  const inOrder = topics.flatMap((topic) => topic.nodes);
  const numberOf = new Map(inOrder.map(({ id }, index) => [id, index + 1]));
  const byNumber = (id: string) =>
    `${numberOf.get(id)}. ${oneLine(inOrder[numberOf.get(id)! - 1]!.title)}`;

  // Each link is written once, under the idea that comes first.
  const linksOf = new Map<string, string[]>();
  for (const { a, b, reason } of edges) {
    const [first, second] = numberOf.get(a)! < numberOf.get(b)! ? [a, b] : [b, a];
    const why = oneLine(reason);
    const line = `- Linked to ${byNumber(second)}${why && ` (${why})`}`;
    linksOf.set(first, [...(linksOf.get(first) ?? []), line]);
  }

  const idea = (node: GraphNode) => {
    const facts = factsOf(node);
    return [
      `### ${byNumber(node.id)}${facts.length ? ` (${facts.join(", ")})` : ""}`,
      ...node.notes.map(({ text }) => `- ${text.trim().replace(/\n\s*/g, "\n  ")}`),
      ...node.findings.map(
        ({ text, title, address }) =>
          `- Found on the web: ${oneLine(text)} (${oneLine(title) || "page"}, ${address})`,
      ),
      ...(linksOf.get(node.id) ?? []),
      ...(originals?.(node.id) ?? []).map(({ text }) => `\n${text.trim().replace(/^/gm, "> ")}`),
    ].join("\n");
  };

  const todos = inOrder
    .filter(({ kind, done }) => kind === "todo" && !done)
    // Those without a date come last.
    .sort((one, other) => (one.due ?? "9999").localeCompare(other.due ?? "9999"));
  const about = [
    `${count(nodes.length, "idea")} and ${count(edges.length, "link")}, exported from Brain Dump on ${dayOf(now)}.`,
    "These are one person’s brain dumps, which a small language model sorted into ideas.",
    edges.length && "Each link is listed once, under the first of its two ideas.",
    nodes.some(({ findings }) => findings.length) &&
      "What was found on the web was added by the app, and is not from the person.",
    originals && "Quotes are the person’s own words.",
  ];
  return (
    [
      `# ${oneLine(name)}`,
      about.filter(Boolean).join(" "),
      ...(todos.length
        ? [
            "## Open todos",
            todos
              .map(({ id, due }) => `- [ ] ${byNumber(id)}${due ? ` (due ${due})` : ""}`)
              .join("\n"),
          ]
        : []),
      ...topics.flatMap((topic) => [
        topic.name === null
          ? `## ${topics.length > 1 ? "Other ideas" : "Ideas"}`
          : `## Topic: ${oneLine(topic.name)}`,
        ...topic.nodes.map(idea),
      ]),
    ].join("\n\n") + "\n"
  );
}

/** What is not plain from the title. */
export function factsOf({ kind, title, about, address, done, due, mentions }: GraphNode): string[] {
  return [
    kind === "source" ? (address ? `web page, ${address}` : "file") : null,
    kind === "made" ? "made by the app" : null,
    kind === "question" || kind === "todo" ? kind : null,
    about && !title.toLowerCase().includes(about.toLowerCase()) ? `about ${oneLine(about)}` : null,
    kind === "todo" && done ? "done" : null,
    kind === "todo" && due ? `due ${due}` : null,
    // What somebody keeps coming back to matters more to them.
    mentions > 1 ? `came up ${mentions} times` : null,
  ].filter((fact) => fact !== null);
}

// ── JSON ──────────────────────────────────────────────

/** For programs. Leaves out what only matters inside the app, such as places. */
function toJson({ name, nodes, edges, topics, originals, now }: Content): string {
  const content = {
    format: "brain-dump",
    version: 1,
    name,
    exportedAt: now.toISOString(),
    topics: topics.flatMap((topic) =>
      topic.name === null ? [] : [{ name: topic.name, ideas: topic.nodes.map(({ id }) => id) }],
    ),
    ideas: nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      ...(node.about && { about: node.about }),
      ...(node.address && { address: node.address }),
      notes: node.notes.map(({ text }) => text),
      ...(node.findings.length && {
        foundOnTheWeb: node.findings.map(({ text, sentence, title, address }) => ({
          text,
          sentence,
          title,
          address,
        })),
      }),
      ...(node.kind === "todo" && { done: node.done, due: node.due }),
      mentions: node.mentions,
      createdAt: new Date(node.createdAt).toISOString(),
      updatedAt: new Date(node.updatedAt).toISOString(),
      ...(originals && { originals: originals(node.id).map(({ text }) => text) }),
    })),
    links: edges.map(({ a, b, reason, by }) => ({ a, b, reason, by })),
  };
  return `${JSON.stringify(content, null, 2)}\n`;
}
