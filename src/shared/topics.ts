import type { Graph } from "./types";

/** Ideas that are linked more to each other than to the rest. */
export interface Topic {
  /** The title of the idea that most of the others hang on. */
  name: string;
  /** That idea first, then the others as they are in the graph. */
  nodeIds: string[];
}

/**
 * Sort a graph into topics, the largest first. Ideas without any links are in
 * none of them. The same graph always gives the same topics.
 *
 * This is the Louvain method: every idea starts alone and joins the neighbour
 * where it adds the most links beyond what chance would give. Then each group
 * counts as one idea, and it starts over until nothing moves.
 */
export function findTopics({ nodes, edges }: Pick<Graph, "nodes" | "edges">): Topic[] {
  const indexOf = new Map(nodes.map(({ id }, index) => [id, index]));
  let links: Links = nodes.map(() => new Map<number, number>());
  for (const { a, b } of edges) {
    const [one, other] = [indexOf.get(a), indexOf.get(b)];
    if (one === undefined || other === undefined) continue;
    addTo(links[one]!, other, 1);
    addTo(links[other]!, one, 1);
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
        [...neighbours[index]!].filter(inside).length + nodes[index]!.mentions / 1000;
      const center = members.reduce((best, index) => (weight(index) > weight(best) ? index : best));
      const others = members.filter((index) => index !== center);
      return {
        name: nodes[center]!.title,
        nodeIds: [center, ...others].map((index) => nodes[index]!.id),
      };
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
  const all = sum(degrees);
  const groupOf = links.map((_, index) => index);
  const groupDegrees = [...degrees];
  let moved = all > 0;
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
        strengths.get(group)! - (groupDegrees[group]! * degrees[index]!) / all;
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
