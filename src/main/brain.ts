import {
  type DumpResult,
  type Entry,
  type EntryKind,
  type GraphNode,
  MAX_DUMP_LENGTH,
  type NodeChanges,
  type SearchResult,
  type SpaceId,
} from "@shared/types";
import {
  ANSWER_SAMPLING,
  CANDIDATES,
  FOUND,
  FOUND_FROM,
  GRAPH_SAMPLING,
  MAX_ANSWER_TOKENS,
  MAX_IDEA_TOKENS,
  MAX_LINK_TOKENS,
  SAME_FROM,
} from "./config";
import type { BrainStore, PlannedIdea } from "./db";
import { askPrompt } from "./graph/ask";
import { likeness, meaningOf, merge, nearest, type Vector } from "./graph/find";
import { linkPrompt, type Links, readLinks, type Seen } from "./graph/link";
import { addMissed, missed, missedPrompt } from "./graph/missed";
import { cutSentences, type Sentence } from "./graph/sentences";
import {
  cutParts,
  type DumpPart,
  type Found,
  type Idea,
  readIdeas,
  splitPrompt,
  wholeDump,
} from "./graph/split";
import { type ChatServer, write } from "./llm";
import { Turns } from "./turns";
import { searchWords } from "./words";

/** The models that the graph is made with. Tests bring their own. */
export interface Models {
  chat: (signal: AbortSignal) => Promise<ChatServer>;
  /** What texts mean. A question is read in a different way than an idea. */
  meaning: (texts: string[], as: "idea" | "question") => Promise<Float32Array[]>;
  /** Whether `meaning` would answer right away. */
  meaningReady: () => boolean;
}

export interface BrainEvents {
  onEntry: (entry: Entry) => void;
  onGraph: (spaceId: SpaceId) => void;
  log: (line: string) => void;
}

/** How often an answer that is being written is shown and saved. */
const SHOW_EVERY_MS = 60;
/** How many ideas are read at once when their meaning is missing. */
const CATCH_UP = 16;

const NOTHING_FOUND = "Nothing here is about that yet.";

/** Turns dumps into graphs, and answers questions about them. */
export class Brain {
  private readonly turns = new Turns();
  private readonly working = new Map<string, AbortController>();
  /** Dumps go one after the other, so that each one sees the ideas of the last. */
  private readonly lanes = { dump: false, question: false };
  private catchingUp = false;
  private closed = false;

  constructor(
    private readonly store: BrainStore,
    private readonly models: Models,
    private readonly events: BrainEvents,
  ) {}

  /** Go on with what was waiting when the app was closed. */
  start(): void {
    void this.work("dump");
  }

  close(): void {
    this.closed = true;
    for (const controller of this.working.values()) controller.abort();
  }

  addDump(spaceId: SpaceId, text: string, source: string | null = null): Entry {
    if (!text.trim()) throw new Error("There is nothing in it.");
    if (text.length > MAX_DUMP_LENGTH) {
      const most = MAX_DUMP_LENGTH.toLocaleString("en");
      throw new Error(
        `${source ? `“${source}”` : "This"} is too long. A dump can have ${most} characters.`,
      );
    }
    return this.add("dump", spaceId, text, source);
  }

  ask(spaceId: SpaceId, question: string): Entry {
    if (!question.trim()) throw new Error("There is no question.");
    return this.add("question", spaceId, question.trim(), null);
  }

  stop(id: string): void {
    const entry = this.store.getEntry(id);
    if (entry?.status === "waiting") this.save({ ...entry, status: "stopped" });
    this.working.get(id)?.abort();
  }

  retry(id: string): void {
    const entry = this.store.getEntry(id);
    if (!entry || !["error", "stopped", "undone"].includes(entry.status)) return;
    this.save({ ...entry, status: "waiting", error: null, answer: "", found: [] });
    void this.work(entry.kind);
  }

  /** Returns how many of its ideas stay in the graph. */
  undo(id: string): number {
    const entry = this.store.getEntry(id);
    if (entry?.kind !== "dump" || entry.status !== "done") return 0;
    const left = this.store.undoDump(id);
    this.events.onEntry(this.store.getEntry(id)!);
    this.events.onGraph(entry.spaceId);
    return left;
  }

  updateNode(id: string, changes: NodeChanges): void {
    this.store.updateNode(id, changes);
    this.events.onGraph(this.store.getNode(id)!.spaceId);
    void this.catchUp();
  }

  /**
   * Ideas about something, best first: by their words, and by what they mean
   * once that model has loaded. With no space, looks everywhere.
   */
  async find(text: string, spaceId?: SpaceId, limit = FOUND): Promise<GraphNode[]> {
    const lists = [this.store.searchWords(searchWords(text), spaceId)];
    if (this.models.meaningReady()) {
      const [vector] = await this.models.meaning([text], "question");
      const near = nearest(vector!, this.store.getVectors(spaceId), limit * 2, FOUND_FROM);
      lists.push(near.map(({ id }) => id));
    }
    return this.store.getNodes(merge(lists, limit));
  }

  async search(text: string, where: { spaceId: SpaceId } | null): Promise<SearchResult[]> {
    const nodes = await this.find(text, where?.spaceId, 20);
    return nodes.map((node) => ({
      node,
      spaceName: node.spaceId && (this.store.getSpace(node.spaceId)?.name ?? null),
    }));
  }

  /** Read ideas whose meaning is not known, such as those that were edited. */
  async catchUp(): Promise<void> {
    if (this.catchingUp || !this.models.meaningReady()) return;
    this.catchingUp = true;
    try {
      for (;;) {
        const nodes = this.store.withoutVector(CATCH_UP);
        if (!nodes.length || this.closed) break;
        const vectors = await this.models.meaning(nodes.map(textOf), "idea");
        if (this.closed) break;
        nodes.forEach((node, index) => {
          // It may have changed again in the meantime, or be gone.
          const now = this.store.getNode(node.id);
          if (now && textOf(now) === textOf(node)) this.store.saveVector(node.id, vectors[index]!);
        });
      }
    } catch (error) {
      this.events.log(`[meaning] ${String(error)}`);
    } finally {
      this.catchingUp = false;
    }
  }

  // ── one after the other ─────────────────────────────

  private add(kind: EntryKind, spaceId: SpaceId, text: string, source: string | null): Entry {
    const entry = this.store.addEntry(kind, spaceId, text, source);
    this.events.onEntry(entry);
    void this.work(kind);
    return entry;
  }

  private save(entry: Entry): void {
    this.store.saveEntry(entry);
    // Read again, because it may have moved to another space meanwhile.
    this.events.onEntry(this.store.getEntry(entry.id)!);
  }

  private async work(kind: EntryKind): Promise<void> {
    if (this.lanes[kind]) return;
    this.lanes[kind] = true;
    try {
      for (;;) {
        const entry = this.closed ? null : this.store.nextEntry(kind);
        if (!entry) break;
        await this.handle(entry);
      }
    } finally {
      this.lanes[kind] = false;
    }
  }

  private async handle(entry: Entry): Promise<void> {
    const controller = new AbortController();
    const { signal } = controller;
    this.working.set(entry.id, controller);
    this.save({ ...entry, status: "working" });
    try {
      if (entry.kind === "dump") {
        const result = await this.sort(entry, signal);
        this.save({ ...entry, status: "done", result });
        this.events.onGraph(this.store.getEntry(entry.id)!.spaceId);
      } else {
        await this.answer(entry, signal);
      }
    } catch (error) {
      // The next launch goes on from here.
      if (this.closed) return;
      const now = this.store.getEntry(entry.id);
      if (!now) return;
      if (signal.aborted) {
        this.save({ ...now, status: "stopped" });
        return;
      }
      this.events.log(`[${entry.kind}] ${String(error)}`);
      this.save({ ...now, status: "error", error: (error as Error).message });
    } finally {
      this.working.delete(entry.id);
    }
  }

  // ── dumps ───────────────────────────────────────────

  private async sort(entry: Entry, signal: AbortSignal): Promise<DumpResult> {
    const ideas = await this.split(entry, signal);
    const vectors = await this.meanings(ideas);
    signal.throwIfAborted();
    const known = this.store.getVectors(entry.spaceId);
    const plan: PlannedIdea[] = [];
    for (const [index, idea] of ideas.entries()) {
      const vector = vectors[index] ?? null;
      const { sameAs, links } = await this.connect(entry, { idea, vector }, known, plan, signal);
      plan.push({ ...idea, key: `new-${index}`, vector, sameAs, links });
    }
    if (entry.source) plan.unshift(sourceNode(entry.source, plan));
    signal.throwIfAborted();
    return this.store.applyDump(entry.id, plan);
  }

  private async split({ text, createdAt }: Entry, signal: AbortSignal): Promise<Idea[]> {
    const sentences = cutSentences(text);
    const now = new Date(createdAt);
    const ideas: Idea[] = [];
    let understood = false;
    for (const part of cutParts(sentences)) {
      // A second try, because a model that is this small now and then slips.
      for (let attempt = 1; attempt <= 2; attempt++) {
        const answer = await this.write(splitPrompt(part), MAX_IDEA_TOKENS, signal);
        const found = readIdeas(answer, sentences, part, now);
        if (!found) {
          this.events.log(`[dump] could not read attempt ${attempt}: ${answer.slice(0, 300)}`);
          continue;
        }
        understood = true;
        ideas.push(...(await this.addMissed(sentences, part, answer, found, now, signal)));
        break;
      }
    }
    if (!ideas.length && understood) this.events.log("[dump] no idea names its sentences");
    return ideas.length ? ideas : [wholeDump(text)];
  }

  /** Have the model look again at what it left out, if there is anything. */
  private async addMissed(
    all: Sentence[],
    part: DumpPart,
    answer: string,
    found: Found[],
    now: Date,
    signal: AbortSignal,
  ): Promise<Found[]> {
    const numbers = missed(part, found);
    if (!numbers.length) return found;
    const more = await this.write(missedPrompt(part, answer, numbers), MAX_IDEA_TOKENS, signal);
    return addMissed(all, found, readIdeas(more, all, part, now) ?? []);
  }

  /** Without the model for it, ideas are still linked by their words. */
  private async meanings(ideas: Idea[]): Promise<(Float32Array | null)[]> {
    try {
      return await this.models.meaning(ideas.map(meaningOf), "idea");
    } catch (error) {
      this.events.log(`[meaning] ${String(error)}`);
      return ideas.map(() => null);
    }
  }

  /** Decide what one new idea belongs to. */
  private async connect(
    { spaceId }: Entry,
    { idea, vector }: { idea: Idea; vector: Float32Array | null },
    known: Vector[],
    plan: PlannedIdea[],
    signal: AbortSignal,
  ): Promise<Links> {
    const lists = [this.store.searchWords(searchWords(meaningOf(idea)), spaceId, CANDIDATES)];
    if (vector) {
      lists.push(nearest(vector, known, CANDIDATES).map(({ id }) => id));
      // Said in one breath, so they may belong together even if they are not alike.
      const before = plan.flatMap(({ key, vector }) => (vector ? [{ id: key, vector }] : []));
      lists.push(nearest(vector, before, CANDIDATES / 2, -1).map(({ id }) => id));
    } else {
      lists.push(plan.map(({ key }) => key).slice(-CANDIDATES / 2));
    }
    const candidates = merge(lists, CANDIDATES).flatMap((id): Seen[] => {
      const planned = plan.find(({ key }) => key === id);
      if (planned) return [{ id, title: planned.title, notes: planned.notes }];
      const node = this.store.getNode(id);
      // A file is linked to what is in it, and to nothing else.
      if (!node || node.kind === "source") return [];
      return [{ id, title: node.title, notes: node.notes.map(({ text }) => text) }];
    });
    if (!candidates.length) return { sameAs: null, links: [] };

    const canBeSame = (id: string) => {
      const other = known.find((one) => one.id === id);
      const node = this.store.getNode(id);
      if (!other || !vector || !node || node.edited) return false;
      return likeness(vector, other.vector) >= SAME_FROM;
    };
    const answer = await this.write(linkPrompt(idea, candidates), MAX_LINK_TOKENS, signal);
    const links = readLinks(answer, candidates, canBeSame);
    if (!links) this.events.log(`[links] could not read: ${answer.slice(0, 200)}`);
    return links ?? { sameAs: null, links: [] };
  }

  private write(
    prompt: Parameters<typeof write>[1],
    maxTokens: number,
    signal: AbortSignal,
  ): Promise<string> {
    return this.turns.take(false, signal, async () => {
      const server = await this.models.chat(signal);
      const { text } = await write(server, prompt, { sampling: GRAPH_SAMPLING, maxTokens, signal });
      return text;
    });
  }

  // ── questions ───────────────────────────────────────

  private async answer(entry: Entry, signal: AbortSignal): Promise<void> {
    const nodes = await this.find(entry.text, entry.spaceId);
    const found = nodes.map(({ id }) => id);
    const current: Entry = { ...entry, status: "working", found };
    // They light up in the graph before the first word is written.
    this.save(current);
    if (!nodes.length) {
      this.save({ ...current, status: "done", answer: NOTHING_FOUND });
      return;
    }
    await this.turns.take(true, signal, async () => {
      const server = await this.models.chat(signal);
      let shown = 0;
      const { text } = await write(server, askPrompt(entry.text, nodes), {
        sampling: ANSWER_SAMPLING,
        maxTokens: MAX_ANSWER_TOKENS,
        signal,
        onText: (soFar) => {
          current.answer = soFar;
          if (Date.now() - shown < SHOW_EVERY_MS) return;
          shown = Date.now();
          this.save(current);
        },
      });
      this.save({ ...current, status: "done", answer: text });
    });
  }
}

const textOf = ({ title, notes }: GraphNode) =>
  meaningOf({ title, notes: notes.map(({ text }) => text) });

/** A file is a node of its own, linked to every idea that came out of it. */
function sourceNode(name: string, plan: PlannedIdea[]): PlannedIdea {
  return {
    key: "source",
    kind: "source",
    title: name,
    notes: [],
    due: null,
    passages: [],
    vector: null,
    sameAs: null,
    links: plan.map(({ key }) => ({ to: key, reason: "from this file" })),
  };
}
