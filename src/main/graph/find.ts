import { FOUND_BESIDE_BEST, FOUND_FROM, RELATED_FROM } from "../config";

export interface Vector {
  id: string;
  vector: Float32Array;
}

/** Both have length 1, so this is the cosine of the angle between them. */
export function likeness(one: Float32Array, other: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < one.length; index++) sum += one[index]! * (other[index] ?? 0);
  return sum;
}

export function nearest(
  vector: Float32Array,
  among: Vector[],
  limit: number,
  from = RELATED_FROM,
): { id: string; score: number }[] {
  return among
    .map((other) => ({ id: other.id, score: likeness(vector, other.vector) }))
    .filter(({ score }) => score >= from)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** The ideas that have to do with a question. */
export function answersTo(question: Float32Array, among: Vector[], limit: number): string[] {
  const near = nearest(question, among, limit, FOUND_FROM);
  const from = (near[0]?.score ?? 0) * FOUND_BESIDE_BEST;
  return near.filter(({ score }) => score >= from).map(({ id }) => id);
}

/**
 * Put several lists into one, best first. What is near the top of more than
 * one list wins. This is reciprocal rank fusion, which needs no scores that can
 * be compared with each other.
 */
export function merge(lists: string[][], limit: number): string[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + index)));
  }
  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
}

/** What the model that finds ideas by meaning gets to read of an idea. */
export const meaningOf = ({ title, notes }: { title: string; notes: string[] }) =>
  [title, ...notes].join("\n").slice(0, 2000);
