import { randomUUID } from "node:crypto";
import { setTimeout as after } from "node:timers/promises";
import {
  type DumpResult,
  type Entry,
  type EntryKind,
  type Graph,
  type GraphNode,
  MAX_DUMP_LENGTH,
  type NodeChanges,
  type SearchResult,
  type SpaceId,
} from "@shared/types";
import {
  ANSWER_SAMPLING,
  BOLD_SAMPLING,
  AT_ONCE,
  CANDIDATES,
  DUMP_PART_TOKENS,
  FILE_PART_TOKENS,
  FOUND,
  GRAPH_SAMPLING,
  LOOKED_AT,
  LOOKED_AT_FROM,
  MAX_ANSWER_TOKENS,
  MAX_IDEA_TOKENS,
  MAX_FILE_TOKENS,
  MAX_LOOK_TOKENS,
  MAX_MEANT_TOKENS,
  MAX_PLAN_TOKENS,
  MAX_NAME_TOKENS,
  MAX_REASON_TOKENS,
  NAMED_FROM,
  REASON_SAMPLING,
  REMEMBERED,
  SAME_FROM,
  SAME_LIKELY,
  USUAL_LIKENESS,
} from "./config";
import type { AboutLess, BrainStore, PlannedIdea } from "./db";
import { findAbouts } from "./graph/about";
import { askPrompt, fitsPrompt } from "./graph/ask";
import {
  answersTo,
  chooseAnswers,
  likeness,
  meaningOf,
  merge,
  nearest,
  type Seen,
  type Vector,
} from "./graph/find";
import {
  leans,
  leansPrompts,
  type Meant,
  meantPrompt,
  meantSchema,
  readMeant,
  readTalk,
  type Talk,
} from "./graph/follow";
import { findIdeas } from "./graph/ideas";
import type { Asked } from "./graph/look";
import type { Maker } from "./make/steps";
import {
  chooseLinks,
  closeness,
  gradeOf,
  gradePrompt,
  type Links,
  readReason,
  reasonPrompt,
  samePrompt,
  sameName,
  yesOf,
} from "./graph/link";
import type { Idea } from "./graph/split";
import { namePrompt, readName, sharedAbout, Topics } from "./graph/topics";
import { type ChatServer, type PromptMessage, weigh, write, type WriteOptions } from "./llm";
import type { ReadAs } from "./models";
import { Turns } from "./turns";
import { searchWords } from "./words";

/** The models that the graph is made with. Tests bring their own. */
export interface Models {
  chat: (signal: AbortSignal) => Promise<ChatServer>;
  /** What texts mean. It depends on what they are read as. */
  meaning: (texts: string[], as: ReadAs) => Promise<Float32Array[]>;
  /** Whether `meaning` would answer right away. */
  meaningReady: () => boolean;
}

export interface BrainEvents {
  onEntry: (entry: Entry) => void;
  onGraph: (spaceId: SpaceId) => void;
  /** Its ideas are in the graph. */
  onSorted: (entry: Entry) => void;
  log: (line: string) => void;
}

/** How often an answer that is being written is shown and saved. */
const SHOW_EVERY_MS = 60;
/** How many ideas are read at once when their meaning is missing. */
const CATCH_UP = 16;
/** Longer than this, nobody waits for topics. */
const PATIENCE_MS = 150;

const NOTHING_FOUND = "Nothing here is about that yet.";
const NOTHING_ELSE = "Nothing else here is about that yet.";

/** Turns dumps into graphs, and answers questions about them. */
export class Brain {
  private readonly turns = new Turns();
  private readonly working = new Map<string, AbortController>();
  /** Dumps go one after the other, so that each one sees the ideas of the last. */
  private readonly lanes = { dump: false, question: false };
  private readonly moving = new AbortController();
  private catchingUp = false;
  /** While it does what can wait. Stopped as soon as there is something else to do. */
  private idling: AbortController | null = null;
  /** What the model is asked by work that can wait. Stopped and asked again later if somebody waits. */
  private readonly steps = new Set<AbortController>();
  private readonly waitingForQuiet: (() => void)[] = [];
  private readonly topics: Topics;
  private closed = false;

  constructor(
    private readonly store: BrainStore,
    private readonly models: Models,
    private readonly events: BrainEvents,
  ) {
    this.topics = new Topics(store, randomUUID);
  }

  /** Go on with what was waiting when the app was closed. */
  start(): void {
    void this.work("dump");
  }

  /** Something is being sorted or answered. */
  get busy(): boolean {
    return this.lanes.dump || this.lanes.question;
  }

  close(): void {
    this.closed = true;
    this.moving.abort();
    this.idling?.abort();
    for (const controller of this.working.values()) controller.abort();
  }

  addDump(
    spaceId: SpaceId,
    text: string,
    source: string | null = null,
    address: string | null = null,
  ): Entry {
    if (!text.trim()) throw new Error("There is nothing in it.");
    if (text.length > MAX_DUMP_LENGTH) {
      const most = MAX_DUMP_LENGTH.toLocaleString("en");
      throw new Error(
        `${source ? `“${source}”` : "This"} is too long. A dump can have ${most} characters.`,
      );
    }
    return this.add("dump", spaceId, text, source, address);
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

  private async readAll(
    as: ReadAs,
    next: () => GraphNode[],
    save: (node: GraphNode, vector: Float32Array) => void,
  ): Promise<void> {
    for (;;) {
      const nodes = next();
      if (!nodes.length || this.closed) return;
      const vectors = await this.models.meaning(nodes.map(textOf), as);
      if (this.closed) return;
      nodes.forEach((node, index) => {
        // It may have changed again in the meantime, or be gone.
        const now = this.store.getNode(node.id);
        if (now && textOf(now) === textOf(node)) save(now, vectors[index]!);
      });
    }
  }

  /**
   * A space as it is now, sorted into topics. The first time, sorting a large
   * one takes seconds. It then comes with the topics that it had before.
   */
  async graph(spaceId: SpaceId): Promise<Graph> {
    const sorting = this.topics.sort(spaceId);
    const isLate = await Promise.race([sorting.then(() => false), after(PATIENCE_MS, true)]);
    if (isLate) {
      void sorting.then(
        (isNew) => isNew && !this.closed && this.events.onGraph(spaceId),
        (error: unknown) => !this.closed && this.events.log(`[topics] ${String(error)}`),
      );
    }
    void this.whileIdle();
    return this.store.getGraph(spaceId);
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
      lists.push(answersTo(vector!, this.store.getVectors(spaceId), limit * 2));
    }
    lists.push(this.store.searchFindings(searchWords(text), spaceId, limit));
    const called = this.store.withTitle(text.trim(), spaceId);
    const ids = new Set([...called, ...merge(lists, limit)]);
    return this.store.getNodes([...ids].slice(0, limit));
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
    const changed = new Set<SpaceId>();
    try {
      await this.readAll(
        "idea",
        () => this.store.withoutVector(CATCH_UP),
        ({ id }, vector) => this.store.saveVector(id, vector),
      );
      await this.readAll(
        "topic",
        () => this.store.withoutTopicVector(CATCH_UP),
        ({ id, spaceId }, vector) => {
          this.topics.learn(id, vector);
          changed.add(spaceId);
        },
      );
    } catch (error) {
      this.events.log(`[meaning] ${String(error)}`);
    } finally {
      this.catchingUp = false;
    }
    // They may belong to other topics now.
    if (!this.closed) for (const spaceId of changed) this.events.onGraph(spaceId);
  }

  /** What can wait until there is nothing else to do. */
  private async whileIdle(): Promise<void> {
    if (this.idling) return;
    this.idling = new AbortController();
    const { signal } = this.idling;
    const isIdle = () => !this.closed && !this.busy && !signal.aborted;
    try {
      let isMore = true;
      while (isMore && isIdle()) {
        isMore = (await this.askAbout(signal)) || (await this.nameTopic(signal));
      }
    } catch (error) {
      if (!signal.aborted) this.events.log(`[idle] ${String(error)}`);
    } finally {
      this.idling = null;
    }
  }

  /** Find out what the ideas of an old dump are about. Returns whether there was one. */
  private async askAbout(signal: AbortSignal): Promise<boolean> {
    const dump = this.store.dumpWithoutAbouts();
    if (!dump) return false;
    const abouts = await this.findAbouts(dump.text, dump.ideas, signal);
    if (signal.aborted) return false;
    this.store.saveAbouts(dump.ideas.map(({ id }, index) => ({ id, about: abouts[index]! })));
    await this.catchUp();
    return true;
  }

  private async nameTopic(signal: AbortSignal): Promise<boolean> {
    const topic = this.store.topicToName(NAMED_FROM);
    if (!topic) return false;
    const { id, spaceId, titles } = topic;
    const about = sharedAbout(topic.abouts);
    if (about && this.store.nameTopic(id, readName(about), titles.length)) {
      this.events.onGraph(spaceId);
      return true;
    }
    // Not in the turn itself, because it may still be loading.
    const server = await this.models.chat(signal);
    const { text } = await this.turns.take(false, signal, () =>
      write(server, namePrompt(titles), {
        sampling: REASON_SAMPLING,
        maxTokens: MAX_NAME_TOKENS,
        signal,
      }),
    );
    if (signal.aborted) return false;
    this.store.nameTopic(id, readName(text), titles.length);
    this.events.onGraph(spaceId);
    return true;
  }

  // ── one after the other ─────────────────────────────

  private add(
    kind: EntryKind,
    spaceId: SpaceId,
    text: string,
    source: string | null,
    address: string | null = null,
  ): Entry {
    const entry = this.store.addEntry(kind, spaceId, text, source, address);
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
    this.idling?.abort();
    for (const step of this.steps) step.abort();
    try {
      for (;;) {
        const entry = this.closed ? null : this.store.nextEntry(kind);
        if (!entry) break;
        await this.handle(entry);
      }
    } finally {
      this.lanes[kind] = false;
      if (!this.busy) for (const go of this.waitingForQuiet.splice(0)) go();
    }
    void this.whileIdle();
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
        // First, so that the new ideas appear where their topic is.
        await this.catchUp();
        this.events.onGraph(this.store.getEntry(entry.id)!.spaceId);
        this.events.onSorted(this.store.getEntry(entry.id)!);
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
    const found = await findIdeas(
      entry.text,
      new Date(entry.createdAt),
      {
        write: (prompt, schema) => this.write(prompt, schema, signal),
        howLikely: (prompt) => this.howLikely(prompt, signal),
      },
      this.events.log,
      entry.source ? FILE_PART_TOKENS : DUMP_PART_TOKENS,
    );
    const ideas = await this.withAbouts(entry.text, found, signal);
    const vectors = await this.meanings(ideas);
    signal.throwIfAborted();
    const known = this.store.getVectors(entry.spaceId);
    const plan: PlannedIdea[] = [];
    for (const [index, idea] of ideas.entries()) {
      const vector = vectors[index] ?? null;
      const { sameAs, links } = await this.connect(
        entry.spaceId,
        { idea, vector },
        known,
        plan,
        signal,
      );
      plan.push({ ...idea, key: `new-${index}`, vector, sameAs, links });
    }
    if (entry.source) plan.unshift(sourceNode(entry.source, entry.address, plan));
    signal.throwIfAborted();
    return this.store.applyDump(entry.id, plan);
  }

  /** A dump does not fail for this. Its ideas are then only harder to sort into topics. */
  private async withAbouts(text: string, ideas: Idea[], signal: AbortSignal) {
    let abouts: (string | null)[] = [];
    try {
      abouts = await this.findAbouts(text, ideas, signal);
    } catch (error) {
      signal.throwIfAborted();
      this.events.log(`[about] ${String(error)}`);
    }
    return ideas.map((idea, index) => ({ ...idea, about: abouts[index] ?? null }));
  }

  private findAbouts(text: string, ideas: AboutLess[] | Idea[], signal: AbortSignal) {
    return findAbouts(text, ideas, (prompt, schema) =>
      this.write(prompt, schema, signal, REASON_SAMPLING),
    );
  }

  /** Without the model for it, ideas are still linked by their words. */
  private async meanings(ideas: Seen[]): Promise<(Float32Array | null)[]> {
    try {
      return await this.models.meaning(ideas.map(meaningOf), "idea");
    } catch (error) {
      this.events.log(`[meaning] ${String(error)}`);
      return ideas.map(() => null);
    }
  }

  /** Decide what a new idea belongs to: something in the graph, or in the same dump. */
  private async connect(
    spaceId: SpaceId,
    { idea, vector }: { idea: Seen; vector: Float32Array | null },
    known: Vector[],
    plan: PlannedIdea[],
    signal: AbortSignal,
    leaveOut: string[] = [],
  ): Promise<Links> {
    const planned = plan.flatMap(({ key, vector }) => (vector ? [{ id: key, vector }] : []));
    const read = [...known, ...planned];
    const near = vector ? nearest(vector, read, CANDIDATES) : [];
    const alike = new Map(near.map(({ id, score }) => [id, score]));
    // Those that the model for meaning has not read are found by their words.
    const isRead = new Set(vector && read.map(({ id }) => id));
    const others = [
      ...this.store.searchWords(searchWords(meaningOf(idea)), spaceId, CANDIDATES),
      ...plan.map(({ key }) => key),
    ].filter((id) => !isRead.has(id) && !leaveOut.includes(id));
    const candidates = [...alike.keys(), ...others]
      .slice(0, CANDIDATES)
      .flatMap((id): Candidate[] => {
        const planned = plan.find(({ key }) => key === id);
        if (planned) return [{ ...planned, id }];
        const node = this.store.getNode(id);
        // A file is linked to what is in it, what was made to what it is for, and neither to more.
        return node && node.kind !== "source" && node.kind !== "made"
          ? [{ id, ...seenOf(node) }]
          : [];
      });

    const rated = await this.forEach(candidates, signal, async (server, candidate) => {
      const likeness = alike.get(candidate.id) ?? USUAL_LIKENESS;
      const grade = gradeOf(await weigh(server, gradePrompt(idea, candidate), signal));
      const isSame = await this.isSame(server, idea, candidate, likeness, signal);
      return { candidate, closeness: closeness(likeness, grade), isSame };
    });
    const twin = rated.find(({ isSame }) => isSame);
    const chosen = chooseLinks(rated.filter((one) => one !== twin));
    const links = await this.forEach(chosen, signal, async (server, { candidate }) => {
      const options = { sampling: REASON_SAMPLING, maxTokens: MAX_REASON_TOKENS, signal };
      const { text } = await write(server, reasonPrompt(idea, candidate), options);
      return { to: candidate.id, reason: readReason(text, idea, candidate) };
    });
    return { sameAs: twin?.candidate.id ?? null, links };
  }

  private async isSame(
    server: ChatServer,
    idea: Seen,
    candidate: Candidate,
    likeness: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    const node = this.store.getNode(candidate.id);
    // Ideas of one dump have just been told apart, and what the user edited stays as it is.
    if (!node || node.edited) return false;
    if (sameName(idea, candidate)) return true;
    if (likeness < SAME_FROM) return false;
    return yesOf(await weigh(server, samePrompt(idea, candidate), signal)) >= SAME_LIKELY;
  }

  /** Draw new links for ideas that were moved, since they lost those to their old space. */
  async linkMoved(ids: string[]): Promise<void> {
    const { signal } = this.moving;
    for (const id of ids) {
      try {
        const node = this.store.getNode(id);
        if (!node || node.kind === "source" || node.kind === "made") continue;
        const known = this.store.getVectors(node.spaceId);
        const vector = known.find((one) => one.id === id)?.vector ?? null;
        const others = known.filter((one) => !ids.includes(one.id));
        const idea = seenOf(node);
        const it = { idea, vector };
        const { links } = await this.connect(node.spaceId, it, others, [], signal, ids);
        const added = this.store.addLinks(id, node.spaceId, links);
        if (added) this.events.onGraph(node.spaceId);
      } catch (error) {
        if (signal.aborted) return;
        this.events.log(`[links] ${String(error)}`);
      }
    }
  }

  /** Ask about each of these in one turn, a few at a time. */
  private forEach<T, R>(
    items: T[],
    signal: AbortSignal,
    ask: (server: ChatServer, item: T) => Promise<R>,
  ): Promise<R[]> {
    if (!items.length) return Promise.resolve([]);
    return this.turns.take(false, signal, async () => {
      const server = await this.models.chat(signal);
      return fewAtOnce(items, (item) => ask(server, item));
    });
  }

  private write(
    prompt: PromptMessage[],
    schema: object,
    signal: AbortSignal,
    sampling: WriteOptions["sampling"] = GRAPH_SAMPLING,
  ): Promise<string> {
    return this.turns.take(false, signal, async () => {
      const server = await this.models.chat(signal);
      const options = { sampling, maxTokens: MAX_IDEA_TOKENS, schema, signal };
      const { text } = await write(server, prompt, options);
      return text;
    });
  }

  private howLikely(prompt: PromptMessage[], signal: AbortSignal): Promise<number> {
    return this.turns.take(false, signal, async () =>
      yesOf(await weigh(await this.models.chat(signal), prompt, signal)),
    );
  }

  // ── working on ideas ────────────────────────────────

  /** The model for work that nobody waits for. Dumps and questions always go first. */
  asked(signal: AbortSignal): Asked {
    return {
      write: (prompt, schema) =>
        this.whenQuiet(signal, async (server, stop) => {
          const options = { sampling: REASON_SAMPLING, maxTokens: MAX_LOOK_TOKENS, schema };
          return (await write(server, prompt, { ...options, signal: stop })).text;
        }),
      weigh: (prompt) => this.whenQuiet(signal, (server, stop) => weigh(server, prompt, stop)),
    };
  }

  maker(signal: AbortSignal): Maker {
    const freely = (
      prompt: PromptMessage[],
      sampling: WriteOptions["sampling"],
      maxTokens: number,
    ) =>
      this.whenQuiet(signal, async (server, stop) => {
        return (await write(server, prompt, { sampling, maxTokens, signal: stop })).text;
      });
    return {
      ...this.asked(signal),
      plan: (prompt, boldly) =>
        freely(prompt, boldly ? BOLD_SAMPLING : REASON_SAMPLING, MAX_PLAN_TOKENS),
      writeFile: (prompt, boldly) =>
        freely(prompt, boldly ? BOLD_SAMPLING : REASON_SAMPLING, MAX_FILE_TOKENS),
    };
  }

  private async whenQuiet<T>(
    signal: AbortSignal,
    ask: (server: ChatServer, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    for (;;) {
      while (this.busy) {
        await new Promise<void>((resolve, reject) => {
          this.waitingForQuiet.push(resolve);
          signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
        });
      }
      const step = new AbortController();
      const either = AbortSignal.any([signal, step.signal]);
      this.steps.add(step);
      try {
        const server = await this.models.chat(either);
        return await this.turns.take(false, either, () => ask(server, either));
      } catch (error) {
        if (signal.aborted || !step.signal.aborted) throw error;
      } finally {
        this.steps.delete(step);
      }
    }
  }

  // ── questions ───────────────────────────────────────

  /** Ideas that may have to do with a question, and how alike they are to it. */
  private async lookAt(
    question: string,
    spaceId: SpaceId,
    pointedAt: string[],
    except: Set<string>,
  ): Promise<{ node: GraphNode; likeness: number }[]> {
    const most = LOOKED_AT + except.size;
    const lists = [this.store.searchWords(searchWords(question), spaceId, most)];
    const alike = new Map<string, number>();
    if (this.models.meaningReady()) {
      const [vector] = await this.models.meaning([question], "question");
      const vectors = this.store.getVectors(spaceId);
      for (const one of vectors) alike.set(one.id, likeness(vector!, one.vector));
      lists.push(nearest(vector!, vectors, most, LOOKED_AT_FROM).map(({ id }) => id));
    }
    const fresh = lists.map((ids) => ids.filter((id) => !except.has(id)));
    return this.store
      .getNodes([...new Set([...pointedAt, ...merge(fresh, LOOKED_AT)])])
      .map((node) => ({ node, likeness: alike.get(node.id) ?? USUAL_LIKENESS }));
  }

  /** What a question means that goes on from the answers before it. Null if it does not. */
  private async goesOn(
    entry: Entry,
    signal: AbortSignal,
  ): Promise<{ talk: Talk; meant: Meant } | null> {
    const turns = this.store.questionsBefore(entry, REMEMBERED).map(({ text, answer, found }) => ({
      question: text,
      answer,
      found: found.map((id) => this.store.getNode(id)),
    }));
    if (!turns.length) return null;
    const talk = readTalk(turns);
    return this.turns.take(true, signal, async () => {
      const server = await this.models.chat(signal);
      const yes = await fewAtOnce(leansPrompts(talk, entry.text), async (prompt) =>
        yesOf(await weigh(server, prompt, signal)),
      );
      if (!leans(yes)) return null;
      const { text } = await write(server, meantPrompt(talk, entry.text), {
        sampling: REASON_SAMPLING,
        maxTokens: MAX_MEANT_TOKENS,
        schema: meantSchema(talk),
        signal,
      });
      return { talk, meant: readMeant(text, talk, entry.text) };
    });
  }

  private async answer(entry: Entry, signal: AbortSignal): Promise<void> {
    const current: Entry = { ...entry, status: "working" };
    this.save(current);
    const before = await this.goesOn(entry, signal);
    const question = before?.meant.question ?? entry.text;
    // What the person points at belongs in the answer, whatever a search says.
    const pointedAt = before?.meant.ideas.map(({ id }) => id) ?? [];
    const wants = before?.meant.wants;
    const known = new Set(wants === "others" ? before?.talk.ideas.map(({ id }) => id) : []);
    const nothing = known.size ? NOTHING_ELSE : NOTHING_FOUND;
    // The last answer in another way needs no more than its own ideas.
    const isAgain = wants === "again" && pointedAt.length > 0;
    const maybe = isAgain ? [] : await this.lookAt(question, entry.spaceId, pointedAt, known);
    if (!maybe.length && !isAgain) {
      this.save({ ...current, status: "done", answer: nothing });
      return;
    }
    await this.turns.take(true, signal, async () => {
      const server = await this.models.chat(signal);
      const rated = await fewAtOnce(maybe, async (one) => {
        const prompt = fitsPrompt(question, seenOf(one.node));
        return { ...one, likely: yesOf(await weigh(server, prompt, signal)) };
      });
      const fitting = chooseAnswers(rated).map(({ node }) => node.id);
      const nodes = this.store.getNodes([...new Set([...pointedAt, ...fitting])].slice(0, FOUND));
      if (!nodes.length) {
        this.save({ ...current, status: "done", answer: nothing });
        return;
      }
      // They light up in the graph before the first word is written.
      current.found = nodes.map(({ id }) => id);
      this.save(current);
      let shown = 0;
      const { text } = await write(
        server,
        askPrompt(question, nodes, isAgain ? before?.talk : undefined),
        {
          sampling: ANSWER_SAMPLING,
          maxTokens: MAX_ANSWER_TOKENS,
          signal,
          onText: (soFar) => {
            current.answer = soFar;
            if (Date.now() - shown < SHOW_EVERY_MS) return;
            shown = Date.now();
            this.save(current);
          },
        },
      );
      this.save({ ...current, status: "done", answer: text });
    });
  }
}

async function fewAtOnce<T, R>(items: T[], ask: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += AT_ONCE) {
    results.push(...(await Promise.all(items.slice(start, start + AT_ONCE).map(ask))));
  }
  return results;
}

type Candidate = Seen & { id: string };

export const seenOf = ({ title, about, notes }: GraphNode): Seen => ({
  title,
  about,
  notes: notes.map(({ text }) => text),
});
export const textOf = (node: GraphNode) => meaningOf(seenOf(node));

/** A file or a web page is a node of its own, linked to every idea that came out of it. */
function sourceNode(name: string, address: string | null, plan: PlannedIdea[]): PlannedIdea {
  return {
    key: "source",
    kind: "source",
    title: name,
    notes: [],
    due: null,
    about: null,
    passages: [],
    vector: null,
    sameAs: null,
    links: plan.map(({ key }) => ({
      to: key,
      reason: address ? "from this page" : "from this file",
    })),
  };
}
