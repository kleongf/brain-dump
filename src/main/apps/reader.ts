import { dayOf } from "@shared/days";
import type { AppRead, Graph, GraphNode, Passage, SpaceId } from "@shared/types";
import { factsOf, oneLine } from "../export";
import { Refusal } from "./door";
import type { AppRequest, Call } from "./tools";

const PAGE = 100;
const FOUND = 20;
const TOPICS = 40;
/** In a list, notes only show what an idea is about. */
const SHORT = 200;
/** A file can be one idea with a hundred pages behind it. */
const MAX_WORDS_LENGTH = 4000;

export interface Source {
  /** The spaces that the user lets other apps read, as they are right now. */
  spaces: () => { id: SpaceId; name: string }[];
  graph: (spaceId: SpaceId) => Promise<Graph>;
  find: (text: string, spaceId: SpaceId, limit: number) => Promise<GraphNode[]>;
  nodes: (ids: string[]) => GraphNode[];
  passages: (nodeId: string) => Passage[];
  /** Whether it is from a file or web page, and not what the user said. */
  isFromElsewhere: (nodeId: string) => boolean;
  /** Has to work before anything is handed out. */
  record: (read: Omit<AppRead, "id" | "at">) => void;
}

interface Answer {
  text: string;
  /** Whose titles, at least, are in it. */
  ideas: GraphNode[];
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
const same = (one: string, other: string) =>
  one.trim().toLowerCase() === other.trim().toLowerCase();
const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length).trimEnd()}… (cut)` : text;

/** Answers the questions of other AI apps, and writes down what they got. */
export class Reader {
  constructor(private readonly source: Source) {}

  async answer({ app, call }: AppRequest): Promise<string> {
    const { text, ideas } = await this.read(call);
    // The user may have changed their mind while this was looked up.
    const open = new Set(this.source.spaces().map(({ id }) => id));
    if (!open.size || ideas.some(({ spaceId }) => !open.has(spaceId))) {
      throw new Refusal("The user has just changed what may be read. Try again.");
    }
    this.source.record({
      app,
      asked: askedFor(call),
      ideas: ideas.map(({ id, title }) => ({ id, title })),
    });
    return text;
  }

  private read(call: Call): Promise<Answer> | Answer {
    switch (call.tool) {
      case "list_spaces":
        return this.listSpaces();
      case "find_ideas":
        return this.find(call.input.text, call.input.space);
      case "list_ideas":
        return this.list(call.input);
      case "read_ideas":
        return this.readIdeas([...new Set(call.input.ids)]);
    }
  }

  /** Two spaces can have the same name. */
  private spacesNamed(name: string) {
    const spaces = this.source.spaces();
    const named = spaces.filter((space) => same(space.name, name));
    if (named.length) return named;
    const names = spaces.map((space) => `“${space.name}”`).join(", ");
    throw new Refusal(`There is no space “${name}” that you may read. You may read: ${names}.`);
  }

  private async listSpaces(): Promise<Answer> {
    const texts: string[] = [];
    for (const { id, name } of this.source.spaces()) {
      const { nodes, edges, topics } = await this.source.graph(id);
      const todos = nodes.filter(({ kind, done }) => kind === "todo" && !done).length;
      const amounts = [
        count(nodes.length, "idea"),
        count(edges.length, "link"),
        count(todos, "open todo"),
      ];
      const largest = topics.slice(0, TOPICS);
      texts.push(
        [
          `## ${oneLine(name)}`,
          amounts.join(", "),
          ...largest.map((topic) => `- Topic: ${oneLine(topic.name)} (${topic.nodeIds.length})`),
          ...(topics.length > TOPICS ? [`- ${topics.length - TOPICS} smaller topics`] : []),
        ].join("\n"),
      );
    }
    return { text: texts.join("\n\n"), ideas: [] };
  }

  private async find(text: string, space?: string): Promise<Answer> {
    const spaces = space === undefined ? this.source.spaces() : this.spacesNamed(space);
    const lists = await Promise.all(spaces.map(({ id }) => this.source.find(text, id, FOUND)));
    // Each is sorted best first, so they take turns.
    const ideas = Array.from({ length: FOUND }, (_, at) => lists.flatMap((list) => list[at] ?? []))
      .flat()
      .slice(0, FOUND);
    if (!ideas.length) return { text: "No ideas about this.", ideas };
    return { text: ideas.map((node) => this.line(node, spaces.length > 1)).join("\n"), ideas };
  }

  private async list({ space, topic, kind, skip = 0 }: ListInput): Promise<Answer> {
    const parts: { name: string; nodes: GraphNode[] }[] = [];
    const known: string[] = [];
    for (const { id } of this.spacesNamed(space)) {
      const { nodes, topics } = await this.source.graph(id);
      const byId = new Map(nodes.map((node) => [node.id, node]));
      for (const { name, nodeIds } of topics) {
        known.push(oneLine(name));
        parts.push({ name: oneLine(name), nodes: nodeIds.flatMap((one) => byId.get(one) ?? []) });
        for (const one of nodeIds) byId.delete(one);
      }
      if (topic === undefined) parts.push({ name: "", nodes: [...byId.values()] });
    }
    if (topic !== undefined && !known.some((name) => same(name, topic))) {
      throw new Refusal(`There is no topic “${topic}” in this space. list_spaces has their names.`);
    }
    const all = parts
      .filter(({ name }) => topic === undefined || same(name, topic))
      .flatMap(({ name, nodes }) => nodes.map((node) => ({ name, node })))
      .filter(({ node }) => kind === undefined || node.kind === kind);
    const shown = all.slice(skip, skip + PAGE);
    const lines: string[] = [];
    let before: string | null = null;
    for (const { name, node } of shown) {
      if (name !== before) lines.push(`\n## ${name || "In no topic"}`);
      before = name;
      lines.push(this.line(node, false));
    }
    const end = skip + shown.length;
    const which = shown.length ? `${skip + 1} to ${end} of ${all.length}` : `None of ${all.length}`;
    if (end < all.length && shown.length) lines.push(`\nMore with skip: ${end}.`);
    return { text: [which, ...lines].join("\n"), ideas: shown.map(({ node }) => node) };
  }

  private async readIdeas(ids: string[]): Promise<Answer> {
    const spaces = new Map(this.source.spaces().map(({ id, name }) => [id, name]));
    const nodes = this.source.nodes(ids).filter(({ spaceId }) => spaces.has(spaceId));
    // It does not say whether there is one that may not be read.
    if (!nodes.length) throw new Refusal("There are no ideas with these IDs that you may read.");
    const graphs = new Map<SpaceId, Graph>();
    for (const { spaceId } of nodes) {
      if (!graphs.has(spaceId)) graphs.set(spaceId, await this.source.graph(spaceId));
    }
    const linked = new Map<string, GraphNode>();
    const texts = nodes.map((node) => {
      const graph = graphs.get(node.spaceId)!;
      const links = graph.edges.flatMap(({ a, b, reason }) => {
        const other = a === node.id ? b : b === node.id ? a : null;
        const idea = other && graph.nodes.find(({ id }) => id === other);
        if (!idea) return [];
        linked.set(idea.id, idea);
        return [`- ${oneLine(idea.title)}${reason && `: ${oneLine(reason)}`} [${idea.id}]`];
      });
      const words = this.source.passages(node.id).map(({ text }) => text.trim());
      const part = (title: string, lines: string[]) => (lines.length ? [title, ...lines] : []);
      return [
        `# ${this.nameOf(node)}`,
        `In ${oneLine(spaces.get(node.spaceId)!)}, since ${dayOf(new Date(node.createdAt))} [${node.id}]`,
        ...part(
          "Notes:",
          node.notes.map(({ text }) => `- ${text.trim().replace(/\n\s*/g, "\n  ")}`),
        ),
        ...part("Linked to:", links),
        ...part(
          "Found on the web by the app, and not from the user:",
          node.findings.map(({ text, address }) => `- ${oneLine(text)} (${address})`),
        ),
        ...part(
          this.source.isFromElsewhere(node.id)
            ? "From a file or web page, and not from the user:"
            : "What the user said, word for word:",
          words.length ? [cut(words.join("\n…\n"), MAX_WORDS_LENGTH).replace(/^/gm, "> ")] : [],
        ),
      ].join("\n");
    });
    for (const { id } of nodes) linked.delete(id);
    return { text: texts.join("\n\n"), ideas: [...nodes, ...linked.values()] };
  }

  private nameOf(node: GraphNode): string {
    const facts = factsOf(node);
    // A source says so itself.
    if (node.kind !== "source" && this.source.isFromElsewhere(node.id)) {
      facts.push("from a file or web page");
    }
    return `${oneLine(node.title)}${facts.length ? ` (${facts.join(", ")})` : ""}`;
  }

  private line(node: GraphNode, withSpace: boolean): string {
    const notes = cut(node.notes.map(({ text }) => oneLine(text)).join("; "), SHORT);
    const spaces = withSpace ? this.source.spaces() : [];
    const space = spaces.find(({ id }) => id === node.spaceId)?.name;
    return `- ${this.nameOf(node)}${notes && `: ${notes}`}${space ? ` (in ${oneLine(space)})` : ""} [${node.id}]`;
  }
}

type ListInput = Extract<Call, { tool: "list_ideas" }>["input"];

/** What the user sees in the list of what was read. */
function askedFor({ tool, input }: Call): string {
  switch (tool) {
    case "list_spaces":
      return "Which spaces and topics there are";
    case "find_ideas":
      return `Ideas about “${oneLine(input.text)}”${input.space ? ` in ${oneLine(input.space)}` : ""}`;
    case "list_ideas":
      return `${input.topic ? `The topic “${oneLine(input.topic)}”` : "The list of ideas"} in ${oneLine(input.space)}`;
    case "read_ideas":
      return input.ids.length === 1 ? "Everything about one idea" : "Everything about a few ideas";
  }
}
