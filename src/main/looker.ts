import type { Entry, GraphNode, Look, Looking, SpaceId } from "@shared/types";
import { seenOf, textOf } from "./brain";
import { TRY_AGAIN_AT_MOST_MS, TRY_AGAIN_MS } from "./config";
import type { BrainStore } from "./db";
import { type Asked, lookInto, type Web } from "./graph/look";
import { SearchRefused } from "./web/error";

export interface LookerParts {
  store: BrainStore;
  model: (signal: AbortSignal) => Asked;
  web: (signal: AbortSignal) => Web;
  onLooking: (spaceId: SpaceId) => void;
  onGraph: (spaceId: SpaceId) => void;
  /** Off in most tests, so that they stay off the web. */
  byItself: boolean;
  log: (line: string) => void;
}

/** Looks things up for ideas, one idea after the other. */
export class Looker {
  private now: { id: string; controller: AbortController } | null = null;
  private going = false;
  /** Why everything waits, and until when. */
  private problem: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private refusals = 0;
  private closed = false;

  constructor(private readonly parts: LookerParts) {}

  /** Go on with what was waiting. After a refusal, this tries again at once. */
  start(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.work();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.now?.controller.abort();
  }

  state(spaceId: SpaceId): Looking {
    const { store } = this.parts;
    const looks = store.listLooks(spaceId);
    const isWaiting = looks.some(({ status }) => status === "waiting");
    const problem = isWaiting ? this.problem : null;
    return { alone: store.looksAlone(spaceId), looks, problem };
  }

  /** The search service refuses, so nobody should wait for what comes of it. */
  get isStuck(): boolean {
    return this.timer !== null;
  }

  /** The user wants it, whatever the model thinks of the idea. */
  look(nodeId: string): void {
    const node = this.parts.store.getNode(nodeId);
    if (!node || node.kind === "source" || node.kind === "made")
      throw new Error("There is nothing to look up here.");
    this.parts.store.addLook(node, textOf(node), false);
    this.parts.onLooking(node.spaceId);
    this.start();
  }

  /**
   * After a dump, look into what it brought, unless that is turned off. A
   * file or web page can hold a hundred ideas, and they are somebody else's.
   */
  sorted(entry: Entry): void {
    const { store, onLooking } = this.parts;
    if (!this.parts.byItself || entry.source || !store.looksAlone(entry.spaceId)) return;
    if (!store.addLooksFor(entry.id, textOf)) return;
    onLooking(entry.spaceId);
    // After a refusal, they wait with the others.
    if (!this.timer) void this.work();
  }

  setAlone(spaceId: SpaceId, on: boolean): void {
    const { store, onLooking } = this.parts;
    store.setLookAlone(spaceId, on);
    const now = !on && this.now && store.getLook(this.now.id);
    if (now && now.alone && this.spaceOf(now) === spaceId) this.stop(now.id);
    onLooking(spaceId);
  }

  stop(id: string): void {
    const look = this.parts.store.getLook(id);
    if (!look) return;
    if (this.now?.id === id) this.now.controller.abort();
    else if (look.status === "waiting") {
      this.parts.store.setLook(id, "stopped");
      this.changed(look);
    }
  }

  undo(id: string): void {
    const look = this.parts.store.getLook(id);
    if (look) this.changed(look, this.parts.store.undoLook(id));
  }

  deleteFinding(id: string): void {
    const node = this.parts.store.deleteFinding(id);
    if (!node) return;
    this.parts.onGraph(node.spaceId);
    this.parts.onLooking(node.spaceId);
  }

  private spaceOf({ nodeId }: Look): SpaceId {
    return (nodeId && this.parts.store.getNode(nodeId)?.spaceId) || null;
  }

  private changed(look: Look, node: GraphNode | null = null): void {
    this.parts.onLooking(this.spaceOf(look));
    if (node) this.parts.onGraph(node.spaceId);
  }

  private async work(): Promise<void> {
    if (this.going) return;
    this.going = true;
    try {
      while (!this.closed && !this.timer) {
        const look = this.parts.store.nextLook();
        if (!look) break;
        await this.handle(look);
      }
    } finally {
      this.going = false;
    }
  }

  private async handle(look: Look): Promise<void> {
    const { store, model, web, log } = this.parts;
    const controller = new AbortController();
    const { signal } = controller;
    this.now = { id: look.id, controller };
    store.setLook(look.id, "working");
    this.changed(look);
    try {
      const node = store.getNode(look.nodeId!)!;
      const sent: string[] = [];
      const { search, open } = web(signal);
      const noting: Web = {
        search: (words) => {
          sent.push(words);
          store.saveSearches(look.id, sent);
          return search(words);
        },
        open,
      };
      const options = { anyway: !look.alone, known: store.knownFor(node.id) };
      const { pages, findings } = await lookInto(seenOf(node), noting, model(signal), options);
      signal.throwIfAborted();
      store.finishLook(look.id, {
        searches: sent,
        pages: pages.map(({ title, url }) => ({ title, address: url })),
        findings: findings.map(({ text, sentence, title, url }) => ({
          text,
          sentence,
          title,
          address: url,
        })),
      });
      this.problem = null;
      this.refusals = 0;
      this.changed(look, store.getNode(node.id));
    } catch (error) {
      // The next launch goes on from here.
      if (this.closed) return;
      if (signal.aborted) store.setLook(look.id, "stopped");
      else if (error instanceof SearchRefused) this.wait(look, error);
      else {
        log(`[look] ${String(error)}`);
        store.setLook(look.id, "error", (error as Error).message);
      }
      this.changed(look);
    } finally {
      this.now = null;
    }
  }

  /** All of them, because the next one would be refused as well. */
  private wait(look: Look, { message, seconds }: SearchRefused): void {
    this.parts.store.setLook(look.id, "waiting");
    this.problem = message;
    const longer = Math.min(TRY_AGAIN_MS * 2 ** this.refusals++, TRY_AGAIN_AT_MOST_MS);
    this.timer = setTimeout(() => this.start(), seconds ? (seconds + 1) * 1000 : longer);
  }
}
