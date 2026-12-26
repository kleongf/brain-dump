import type { GraphNode, News, SinceLast } from "@shared/types";
import { AWAY_MS, BRING_BACK, LATELY_MS, NOT_AGAIN_MS } from "./config";
import type { BrainStore } from "./db";
import { chooseOld } from "./graph/back";
import { likeness } from "./graph/find";

/** Knows when the user was here, and what is new for them after a while. */
export class Visits {
  private isHere = false;
  private isNew = false;
  private closed = false;

  constructor(
    private readonly store: BrainStore,
    private readonly onBack: () => void,
  ) {}

  /** They look at the window. */
  arrive(now = Date.now()): void {
    if (this.closed) return;
    this.isHere = true;
    if (!this.store.arrive(now, AWAY_MS)) return;
    this.bringBack(now);
    this.isNew = true;
    this.onBack();
  }

  leave(now = Date.now()): void {
    // A window that is closed later was in the background until then.
    if (this.isHere && !this.closed) this.store.leave(now);
    this.isHere = false;
  }

  close(): void {
    this.leave();
    this.closed = true;
  }

  /** The model has compared these ideas already, so nothing has to be asked again. */
  private bringBack(now: number): void {
    const links = this.store.listOldLinks(LATELY_MS, now - NOT_AGAIN_MS);
    const vectors = new Map<string, Float32Array | null>();
    const vectorOf = (id: string) => {
      if (!vectors.has(id)) vectors.set(id, this.store.getVector(id));
      return vectors.get(id)!;
    };
    const chosen = chooseOld(
      links,
      ({ id, beside }) => {
        const [one, other] = [vectorOf(id), vectorOf(beside)];
        return one && other && likeness(one, other);
      },
      BRING_BACK,
    );
    this.store.saveBroughtBack(now, chosen);
  }

  /** As it is now, so also what came since they are back. */
  news(): SinceLast | null {
    const visit = this.store.getVisit();
    if (!visit) return null;
    const { store, isNew } = this;
    this.isNew = false;
    const names = new Map(store.listSpaces().map(({ id, name }) => [id, name]));
    const about = (node: GraphNode): News => ({
      node,
      spaceName: (node.spaceId && names.get(node.spaceId)) ?? null,
    });
    return {
      isNew,
      since: visit.since,
      asking: store.getNodes(store.listAsking()).map(about),
      made: store.listMadeSince(visit.since).flatMap(({ id, madeFor }) => {
        const node = store.getNode(id);
        const title = madeFor && store.getNode(madeFor)?.title;
        return node ? [{ ...about(node), madeFor: title || null }] : [];
      }),
      found: store.listFoundSince(visit.since).flatMap(({ id, findings }) => {
        const node = store.getNode(id);
        const isNew = (finding: { id: string }) => findings.includes(finding.id);
        return node ? [{ ...about(node), findings: node.findings.filter(isNew) }] : [];
      }),
      back: store.listBroughtBack(visit.at).flatMap(({ id, beside: besideId, reason }) => {
        const [node, beside] = [store.getNode(id), store.getNode(besideId)];
        return node && beside ? [{ ...about(node), beside, reason }] : [];
      }),
    };
  }
}
