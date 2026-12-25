import type { Graph, GraphNode } from "../../src/shared/types";
import { LINKS, NONSENSE, type TrialDump, type Wanted } from "./dumps";

export const textOf = ({ title, notes }: GraphNode) =>
  [title, ...notes.map(({ text }) => text)].join(" · ");

/**
 * Find the node for every idea that was wanted. `came` are the nodes that hold
 * a passage of this dump. An idea whose words are in the title wins over one
 * that has them in a note, and two ideas may not share a node if there is
 * another one for them.
 */
export function match(wanted: Wanted[], came: GraphNode[]): Map<string, GraphNode> {
  const found = new Map<string, GraphNode>();
  const taken = new Set<string>();
  const tries: ((idea: Wanted, node: GraphNode) => boolean)[] = [
    (idea, node) => !taken.has(node.id) && idea.words.test(node.title),
    (idea, node) => !taken.has(node.id) && idea.words.test(textOf(node)),
  ];
  for (const fits of tries) {
    for (const idea of wanted) {
      if (found.has(idea.id)) continue;
      const node = came.find((one) => fits(idea, one));
      if (!node) continue;
      found.set(idea.id, node);
      taken.add(node.id);
    }
  }
  return found;
}

export type Verdict = "good" | "bad" | "look";

/** What is known about a link. Most have to be looked at by a person. */
export function judge(one: string[], other: string[]): Verdict {
  const has = ([a, b]: [string, string]) =>
    (one.includes(a) && other.includes(b)) || (one.includes(b) && other.includes(a));
  if (LINKS.some(has)) return "good";
  return NONSENSE.some(has) ? "bad" : "look";
}

const COMMON = new Set(
  "a an and are as at be but by can do for from has have if in into is it its of on or so that the their them then there they this to up was we were what when which who will with would you your i my me not no".split(
    " ",
  ),
);

/** Words of a note that were never said, by their first five letters. */
export function madeUp(note: string, dump: string): string[] {
  const stems = (text: string) =>
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.slice(0, 5));
  const said = new Set(stems(dump));
  return stems(note).filter(
    (stem) => !said.has(stem) && !COMMON.has(stem) && (stem.length > 2 || /\d/.test(stem)),
  );
}

export function linksBetween(graph: Graph): [GraphNode, GraphNode, string][] {
  const node = (id: string) => graph.nodes.find((one) => one.id === id)!;
  return graph.edges.map(({ a, b, reason }) => [node(a), node(b), reason]);
}

export const part = (count: number, of: number) => (of ? Math.round((count / of) * 100) : 100);

export const wordsIn = ({ text }: TrialDump) => text.split(/\s+/).length;
