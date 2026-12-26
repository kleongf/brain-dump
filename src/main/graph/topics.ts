import type { GraphNode, SpaceId } from "@shared/types";
import {
  ALIKE_FROM,
  FILE_LINK_COUNTS,
  HOLDS_FROM,
  LONGEST_TOPIC_NAME,
  MOST_ALIKE,
  TOPIC_NUMBERS,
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
 * This is the Louvain method: every idea starts alone and joins the neighbours
 * that pull it the most. Each idea that is already there has to be made up for
 * with HOLDS_FROM. Then each group counts as one idea, and it starts over until
 * nothing moves. That is known as the constant Potts model. The usual way
 * compares with chance, and then small subjects run into each other as the
 * graph grows.
 */
export async function findTopics(
  nodes: Pick<GraphNode, "id" | "mentions">[],
  pulls: Pull[],
): Promise<string[][]> {
  const all = linksOf(nodes, pulls);
  let links = all;
  let sizes = new Float64Array(nodes.length).fill(1);
  let groupOf = Int32Array.from(nodes.keys());
  for (;;) {
    const joined = await joinNeighbours(links, sizes);
    if (joined.count === sizes.length) break;
    groupOf = groupOf.map((group) => joined.groupOf[group]!);
    links = asOne(links, joined);
    sizes = sumsOf(sizes, joined);
  }

  const groups = new Map<number, number[]>();
  for (const [index, group] of groupOf.entries()) {
    const members = groups.get(group);
    if (members) members.push(index);
    else groups.set(group, [index]);
  }
  /** How much an idea hangs on the others in its group. */
  const weight = (index: number) => {
    let total = 0;
    for (let at = all.starts[index]!; at < all.starts[index + 1]!; at++) {
      if (groupOf[all.to[at]!] === groupOf[index]) total += all.strengths[at]!;
    }
    return total + nodes[index]!.mentions / 1000;
  };
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .sort((one, other) => other.length - one.length || one[0]! - other[0]!)
    .map((members) => {
      const weights = members.map(weight);
      const center = members[weights.indexOf(Math.max(...weights))]!;
      const others = members.filter((index) => index !== center);
      return [center, ...others].map((index) => nodes[index]!.id);
    });
}

/**
 * Who pulls whom. Those that pull number `n` are in `to`, from `starts[n]` up to
 * `starts[n + 1]`. Plain lists of numbers, because there can be a million.
 */
interface Links {
  starts: Int32Array;
  to: Int32Array;
  strengths: Float64Array;
}

/** Which group each one is in. Groups are numbered from 0. */
interface Groups {
  groupOf: Int32Array;
  count: number;
}

/** Adds up amounts by number. Much faster than a map, because it is used again and again. */
class Sums {
  readonly of: Float64Array;
  /** The numbers that something was added to, in that order. */
  readonly keys: Int32Array;
  size = 0;
  private readonly has: Uint8Array;

  constructor(count: number) {
    this.of = new Float64Array(count);
    this.keys = new Int32Array(count);
    this.has = new Uint8Array(count);
  }

  add(key: number, amount: number): void {
    if (!this.has[key]) {
      this.has[key] = 1;
      this.keys[this.size++] = key;
    }
    this.of[key]! += amount;
  }

  clear(): void {
    for (let at = 0; at < this.size; at++) {
      const key = this.keys[at]!;
      this.of[key] = 0;
      this.has[key] = 0;
    }
    this.size = 0;
  }
}

function linksOf(nodes: Pick<GraphNode, "id">[], pulls: Pull[]): Links {
  const indexOf = new Map(nodes.map(({ id }, index) => [id, index]));
  const starts = new Int32Array(nodes.length + 1);
  const pairs = new Int32Array(pulls.length * 2);
  const amounts = new Float64Array(pulls.length);
  let count = 0;
  for (const { a, b, strength } of pulls) {
    const [one, other] = [indexOf.get(a), indexOf.get(b)];
    if (one === undefined || other === undefined) continue;
    pairs[count * 2] = one;
    pairs[count * 2 + 1] = other;
    amounts[count++] = strength;
    starts[one + 1]!++;
    starts[other + 1]!++;
  }
  for (let index = 0; index < nodes.length; index++) starts[index + 1]! += starts[index]!;
  const next = starts.slice();
  const to = new Int32Array(count * 2);
  const strengths = new Float64Array(count * 2);
  for (let at = 0; at < count * 2; at++) {
    const place = next[pairs[at]!]!++;
    to[place] = pairs[at ^ 1]!;
    strengths[place] = amounts[at >> 1]!;
  }
  return { starts, to, strengths };
}

async function joinNeighbours(
  { starts, to, strengths }: Links,
  sizes: Float64Array,
): Promise<Groups> {
  const groupOf = Int32Array.from(sizes.keys());
  const groupSizes = sizes.slice();
  const pulled = new Sums(sizes.length);
  let moved = true;
  while (moved) {
    await pause();
    moved = false;
    for (let index = 0; index < sizes.length; index++) {
      const own = groupOf[index]!;
      const size = sizes[index]!;
      groupSizes[own]! -= size;
      pulled.clear();
      pulled.add(own, 0);
      for (let at = starts[index]!; at < starts[index + 1]!; at++) {
        if (to[at] !== index) pulled.add(groupOf[to[at]!]!, strengths[at]!);
      }
      const gain = (group: number) => pulled.of[group]! - HOLDS_FROM * groupSizes[group]! * size;
      let best = own;
      for (let at = 1; at < pulled.size; at++) {
        const group = pulled.keys[at]!;
        // Clearly better, so that rounding cannot make it go back and forth.
        if (gain(group) > gain(best) + 1e-9) best = group;
      }
      groupSizes[best]! += size;
      groupOf[index] = best;
      if (best !== own) moved = true;
    }
  }
  const numbers = new Map([...new Set(groupOf)].map((group, number) => [group, number]));
  return { groupOf: groupOf.map((group) => numbers.get(group)!), count: numbers.size };
}

function sumsOf(sizes: Float64Array, { groupOf, count }: Groups): Float64Array<ArrayBuffer> {
  const sums = new Float64Array(count);
  for (const [index, group] of groupOf.entries()) sums[group]! += sizes[index]!;
  return sums;
}

/** Each group as if it was one idea. */
function asOne(links: Links, { groupOf, count }: Groups): Links {
  const members: number[][] = Array.from({ length: count }, () => []);
  for (const [index, group] of groupOf.entries()) members[group]!.push(index);
  const starts = new Int32Array(count + 1);
  const to: number[] = [];
  const strengths: number[] = [];
  const sums = new Sums(count);
  for (const [group, indexes] of members.entries()) {
    sums.clear();
    for (const index of indexes) {
      for (let at = links.starts[index]!; at < links.starts[index + 1]!; at++) {
        sums.add(groupOf[links.to[at]!]!, links.strengths[at]!);
      }
    }
    for (let at = 0; at < sums.size; at++) {
      to.push(sums.keys[at]!);
      strengths.push(sums.of[sums.keys[at]!]!);
    }
    starts[group + 1] = to.length;
  }
  return { starts, to: Int32Array.from(to), strengths: Float64Array.from(strengths) };
}

/** Topics that are still much the same keep their ID, and with it their name and color. */
export function keepTopics(found: string[][], before: SavedTopic[], newId: () => string) {
  const topicOf = new Map(found.flatMap((ids, index) => ids.map((id) => [id, index] as const)));
  const matches = before.flatMap((old) => {
    const shared = new Map<number, number>();
    for (const id of old.nodeIds) {
      const index = topicOf.get(id);
      if (index !== undefined) shared.set(index, (shared.get(index) ?? 0) + 1);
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

/** For how long the app may be held up in one go, in milliseconds. */
const AT_A_TIME = 12;

/** Lets the app do something else for a moment. */
const pause = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Keeps the topics of each space up to date. Two things pull ideas together:
 * the links between them, and how alike their topics are to the model for meaning.
 * Links that say that one idea helps with another do not pull. Tomatoes help with
 * the sauce, but the garden and the kitchen are still two topics.
 */
export class Topics {
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: BrainStore,
    private readonly newId: () => string,
  ) {}

  /** What an idea is about, from the model for meaning. */
  learn(id: string, vector: Float32Array): void {
    this.store.saveTopicVector(id, shorten(vector));
  }

  /**
   * One after the other, so that nobody gets topics that are older than what
   * they saw before. Resolves to whether they are different now.
   */
  sort(spaceId: SpaceId): Promise<boolean> {
    const sorting = this.last.then(async () => {
      await this.compare(spaceId);
      const { nodes, edges } = this.store.getGraph(spaceId);
      const helping = new Set(this.store.listHelping(spaceId));
      const links = edges.filter(({ id }) => !helping.has(id));
      await pause();
      const alike = this.pullsOfAlike(spaceId);
      await pause();
      const found = await findTopics(nodes, pullsOfLinks(nodes, links).concat(alike));
      const before = this.store.getTopics(spaceId);
      const topics = keepTopics(found, before, this.newId);
      const isNew = JSON.stringify(topics) !== JSON.stringify(before);
      if (isNew) this.store.saveTopics(spaceId, topics);
      return isNew;
    });
    this.last = sorting.catch(() => {});
    return sorting;
  }

  /** Each idea is compared with those before it only once, because that takes a while. */
  private async compare(spaceId: SpaceId): Promise<void> {
    const left = this.store.listNotCompared(spaceId).values();
    let next = left.next();
    if (next.done) return;
    const known = this.store.listCompared(spaceId);
    while (!next.done) {
      await pause();
      // Many at once, because each change that is saved takes a while, too.
      this.store.together(() => {
        const start = performance.now();
        for (; !next.done && performance.now() - start < AT_A_TIME; next = left.next()) {
          const vector = this.store.getTopicVector(next.value, spaceId);
          if (!vector) continue;
          const number = this.store.saveAlike(next.value, spaceId, mostAlike(vector, known));
          known.push({ number, vector });
        }
      });
    }
  }

  private pullsOfAlike(spaceId: SpaceId): Pull[] {
    const alike = this.store.getAlike(spaceId);
    const idOf = new Map(alike.map(({ id, number }) => [number, id]));
    return alike.flatMap(({ id: a, others }) => {
      const pulls: Pull[] = [];
      for (let at = 0; at < others.length; at += 2) {
        const b = idOf.get(others[at]!);
        const strength = (others[at + 1]! - ALIKE_FROM) / (1 - ALIKE_FROM);
        if (b) pulls.push({ a, b, strength });
      }
      return pulls;
    });
  }
}

/** The number of each and how alike it is, one after the other. */
function mostAlike(
  vector: Float32Array,
  among: { number: number; vector: Float32Array }[],
): Float32Array {
  const alike: [number: number, score: number][] = [];
  for (const other of among) {
    const score = likeness(vector, other.vector);
    if (score > ALIKE_FROM) alike.push([other.number, score]);
  }
  alike.sort(([, one], [, other]) => other - one);
  return Float32Array.from(alike.slice(0, MOST_ALIKE).flat());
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

/** What most of these ideas are about, if there is such a thing. */
export function sharedAbout(abouts: (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const about of abouts) {
    const key = about?.toLowerCase();
    if (!about || !key) continue;
    const count = (counts.get(key) ?? 0) + 1;
    if (count * 2 > abouts.length) return about;
    counts.set(key, count);
  }
  return null;
}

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
