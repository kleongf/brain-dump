import type { GraphNode, SpaceId } from "@shared/types";
import {
  ALIKE_FROM,
  ALIKE_SURE,
  FEW_PULLS,
  FILE_LINK_COUNTS,
  LONGEST_TOPIC_NAME,
  MOST_ALIKE,
  MOST_SAID_TOGETHER,
  SAID_TOGETHER_COUNTS,
  SAID_TOGETHER_FROM,
  SAID_TOGETHER_SURE,
  TOPIC_NUMBERS,
  TOPICS_APART,
} from "../config";
import type { BrainStore, SavedTopic } from "../db";
import { harmless, type PromptMessage } from "../llm";
import { likeness } from "./find";

/** How strongly two ideas pull each other into one topic. */
export interface Pull {
  a: string;
  b: string;
  strength: number;
}

/**
 * Sort ideas into topics, the largest first. Each is a list of IDs, with the
 * idea first that the others hang on most. Ideas that nothing pulls are in no
 * topic. The same input always gives the same topics.
 *
 * This is the Louvain method: every idea starts alone and joins the neighbour
 * where it adds the most links beyond what chance would give. Then each group
 * counts as one idea, and it starts over until nothing moves.
 */
export function findTopics(nodes: Pick<GraphNode, "id" | "mentions">[], pulls: Pull[]): string[][] {
  const indexOf = new Map(nodes.map(({ id }, index) => [id, index]));
  let links: Links = nodes.map(() => new Map<number, number>());
  for (const { a, b, strength } of pulls) {
    const [one, other] = [indexOf.get(a), indexOf.get(b)];
    if (one === undefined || other === undefined) continue;
    addTo(links[one]!, other, strength);
    addTo(links[other]!, one, strength);
  }

  const neighbours = links;
  let groupOf = nodes.map((_, index) => index);
  for (;;) {
    const joined = joinNeighbours(links);
    const count = new Set(joined).size;
    if (count === links.length) break;
    groupOf = groupOf.map((group) => joined[group]!);
    links = asOne(links, joined, count);
  }

  const groups = new Map<number, number[]>();
  for (const [index, group] of groupOf.entries()) {
    groups.set(group, [...(groups.get(group) ?? []), index]);
  }
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .sort((one, other) => other.length - one.length || one[0]! - other[0]!)
    .map((members) => {
      const inside = ([other]: [number, number]) => groupOf[other] === groupOf[members[0]!];
      const weight = (index: number) =>
        sum([...neighbours[index]!].filter(inside).map(([, strength]) => strength)) +
        nodes[index]!.mentions / 1000;
      const center = members.reduce((best, index) => (weight(index) > weight(best) ? index : best));
      const others = members.filter((index) => index !== center);
      return [center, ...others].map((index) => nodes[index]!.id);
    });
}

/** For each group, how strongly it is linked to others, and to itself. */
type Links = Map<number, number>[];

function addTo(sums: Map<number, number>, key: number, amount: number): void {
  sums.set(key, (sums.get(key) ?? 0) + amount);
}

const sum = (numbers: Iterable<number>) => {
  let total = 0;
  for (const number of numbers) total += number;
  return total;
};

/** Which group each one ends up in, numbered from 0. */
function joinNeighbours(links: Links): number[] {
  const degrees = links.map((to) => sum(to.values()));
  // With only a few ideas, chance would seem to give so much that topics fall apart.
  const all = Math.max(sum(degrees), FEW_PULLS);
  const groupOf = links.map((_, index) => index);
  const groupDegrees = [...degrees];
  let moved = true;
  while (moved) {
    moved = false;
    for (const [index, to] of links.entries()) {
      const own = groupOf[index]!;
      groupDegrees[own]! -= degrees[index]!;
      const strengths = new Map([[own, 0]]);
      for (const [other, strength] of to) {
        if (other !== index) addTo(strengths, groupOf[other]!, strength);
      }
      const gain = (group: number) =>
        strengths.get(group)! - (TOPICS_APART * groupDegrees[group]! * degrees[index]!) / all;
      let best = own;
      for (const group of strengths.keys()) {
        // Clearly better, so that rounding cannot make it go back and forth.
        if (gain(group) > gain(best) + 1e-9) best = group;
      }
      groupDegrees[best]! += degrees[index]!;
      groupOf[index] = best;
      if (best !== own) moved = true;
    }
  }
  const numbers = new Map([...new Set(groupOf)].map((group, number) => [group, number]));
  return groupOf.map((group) => numbers.get(group)!);
}

function asOne(links: Links, groupOf: number[], count: number): Links {
  const merged: Links = Array.from({ length: count }, () => new Map<number, number>());
  for (const [index, to] of links.entries()) {
    for (const [other, strength] of to) {
      addTo(merged[groupOf[index]!]!, groupOf[other]!, strength);
    }
  }
  return merged;
}

/** Topics that are still much the same keep their ID, and with it their name and color. */
export function keepTopics(found: string[][], before: SavedTopic[], newId: () => string) {
  const topicOf = new Map(found.flatMap((ids, index) => ids.map((id) => [id, index] as const)));
  const matches = before.flatMap((old) => {
    const shared = new Map<number, number>();
    for (const id of old.nodeIds) {
      const index = topicOf.get(id);
      if (index !== undefined) addTo(shared, index, 1);
    }
    return [...shared]
      .filter(([, count]) => count * 2 >= old.nodeIds.length)
      .map(([index, count]) => ({ old, index, count }));
  });
  const kept = new Map<number, SavedTopic>();
  const used = new Set<SavedTopic>();
  for (const { old, index } of matches.sort((one, other) => other.count - one.count)) {
    if (kept.has(index) || used.has(old)) continue;
    kept.set(index, old);
    used.add(old);
  }
  return found.map((nodeIds, index): SavedTopic => {
    const { id, name, namedFor } = kept.get(index) ?? { id: newId(), name: null, namedFor: 0 };
    return { id, name, namedFor, nodeIds };
  });
}

interface Compared {
  spaceId: SpaceId;
  near: Map<string, number>;
  mates: Map<string, number>;
}

/** From 0 to 1. */
const between = (score: number, from: number, sure: number) =>
  Math.min(1, Math.max(0, (score - from) / (sure - from)));

/** For how long the app may be held up in one go, in milliseconds. */
const AT_A_TIME = 12;

/**
 * Keeps the topics of each space up to date. What pulls ideas together are the
 * links between them, and how alike their topics are to the model for meaning.
 * If they were said together, less is enough.
 */
export class Topics {
  /** For each idea that was compared, the few that are most alike, and those of the same dump. */
  private readonly alike = new Map<string, Compared>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: BrainStore,
    private readonly newId: () => string,
  ) {}

  /** What an idea is about, from the model for meaning. */
  learn(id: string, vector: Float32Array): void {
    this.store.saveTopicVector(id, shorten(vector));
    this.forget(id);
  }

  private forget(id: string): void {
    const { near, mates } = this.alike.get(id) ?? {};
    for (const other of [...(near?.keys() ?? []), ...(mates?.keys() ?? [])]) {
      this.alike.get(other)?.near.delete(id);
      this.alike.get(other)?.mates.delete(id);
    }
    this.alike.delete(id);
  }

  /** One after the other, so that nobody gets topics that are older than what they saw before. */
  sort(spaceId: SpaceId): Promise<void> {
    const sorting = this.last.then(async () => {
      await this.compare(spaceId);
      const { nodes, edges } = this.store.getGraph(spaceId);
      const before = this.store.getTopics(spaceId);
      const found = findTopics(nodes, [...pullsOfLinks(nodes, edges), ...this.pulls(nodes)]);
      const topics = keepTopics(found, before, this.newId);
      if (JSON.stringify(topics) !== JSON.stringify(before)) this.store.saveTopics(spaceId, topics);
    });
    this.last = sorting.catch(() => {});
    return sorting;
  }

  private pulls(nodes: GraphNode[]): Pull[] {
    return nodes.flatMap(({ id: a }) => {
      const { near = new Map<string, number>(), mates = new Map<string, number>() } =
        this.alike.get(a) ?? {};
      return [
        ...[...near]
          // Both may have each other on their lists.
          .filter(([b]) => a < b || !this.alike.get(b)?.near.has(a))
          .map(([b, score]) => ({ a, b, strength: between(score, ALIKE_FROM, ALIKE_SURE) })),
        ...[...mates]
          .filter(([b]) => a < b)
          .map(([b, score]) => ({
            a,
            b,
            strength: SAID_TOGETHER_COUNTS * between(score, SAID_TOGETHER_FROM, SAID_TOGETHER_SURE),
          })),
      ];
    });
  }

  /** Each idea is compared with all others only once, because that takes a while. */
  private async compare(spaceId: SpaceId): Promise<void> {
    const isNew = (id: string) => this.alike.get(id)?.spaceId !== spaceId;
    if (!this.store.listTopicVectors(spaceId).some(isNew)) return;
    const vectors = this.store.getTopicVectors(spaceId);
    const known = vectors.filter(({ id }) => !isNew(id));
    let start = performance.now();
    for (const one of vectors.filter(({ id }) => isNew(id))) {
      this.forget(one.id);
      this.alike.set(one.id, { spaceId, near: new Map(), mates: new Map() });
      for (const other of known) {
        const score = likeness(one.vector, other.vector);
        const isMate = one.dump !== null && one.dump === other.dump;
        if (isMate && one.together <= MOST_SAID_TOGETHER && score > SAID_TOGETHER_FROM) {
          this.alike.get(one.id)?.mates.set(other.id, score);
          this.alike.get(other.id)?.mates.set(one.id, score);
        }
        if (score <= ALIKE_FROM) continue;
        this.note(one.id, other.id, score);
        this.note(other.id, one.id, score);
      }
      known.push(one);
      if (performance.now() - start < AT_A_TIME) continue;
      await new Promise((resolve) => setImmediate(resolve));
      start = performance.now();
    }
  }

  private note(id: string, other: string, score: number): void {
    const near = this.alike.get(id)?.near;
    if (!near) return;
    near.set(other, score);
    if (near.size <= MOST_ALIKE) return;
    const [least] = [...near].reduce((low, one) => (one[1] < low[1] ? one : low));
    near.delete(least);
  }
}

export function shorten(vector: Float32Array): Float32Array {
  const short = vector.slice(0, TOPIC_NUMBERS);
  const length = Math.hypot(...short) || 1;
  return short.map((number) => number / length);
}

/** A file is linked to all that is in it, which may be about many things. */
function pullsOfLinks(nodes: GraphNode[], edges: { a: string; b: string }[]): Pull[] {
  const files = new Set(nodes.filter(({ kind }) => kind === "source").map(({ id }) => id));
  return edges.map(({ a, b }) => ({
    a,
    b,
    strength: files.has(a) || files.has(b) ? FILE_LINK_COUNTS : 1,
  }));
}

// ── names ─────────────────────────────────────────────

const NAME = `You get a group of ideas from one person's notes. Name what they are about, as you would name a folder for them: 1 to 3 words, as exact as you can, and true for most of them. Answer with the name only.

Example:
- Grow tomatoes on the balcony
- Buy pots of 20 liters
- Start basil from seeds
Name: Balcony garden`;

/** More than this say nothing new. */
const TITLES = 24;

export const namePrompt = (titles: string[]): PromptMessage[] => [
  { role: "system", content: NAME },
  {
    role: "user",
    content: `The group:\n${titles
      .slice(0, TITLES)
      .map((title) => `- ${harmless(title.replace(/\s+/g, " ").slice(0, 100))}`)
      .join("\n")}\nName:`,
  },
];

/** Null if it is no name. The topic is then called like its first idea. */
export function readName(answer: string): string | null {
  const name = answer
    .trim()
    .split("\n")[0]!
    .replace(/^name:/i, "")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, "")
    .replace(/\s+/g, " ");
  if (!name || name.length > LONGEST_TOPIC_NAME) return null;
  return name[0]!.toUpperCase() + name.slice(1);
}
