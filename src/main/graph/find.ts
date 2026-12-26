import {
  ANSWER_BESIDE_BEST,
  ANSWER_FROM,
  CANDIDATES,
  ELSEWHERE,
  FOUND,
  FOUND_BESIDE_BEST,
  FOUND_FROM,
  RELATED_FROM,
  SURE_COUNTS,
} from "../config";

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

/**
 * The ideas that the model compares a new one with: those that are most alike,
 * and a few that are most alike among those about something else. `same` has
 * those that are about the same thing. In a large topic, they would take all
 * the places.
 */
export function toCompare(vector: Float32Array, among: Vector[], same: Set<string>) {
  const all = nearest(vector, among, Infinity);
  const elsewhere = all.filter(({ id }) => !same.has(id)).slice(0, ELSEWHERE);
  return [...new Set([...all.slice(0, CANDIDATES), ...elsewhere])];
}

/** The ideas that a search finds. It has to be quick, so the chat model is not asked. */
export function answersTo(question: Float32Array, among: Vector[], limit: number): string[] {
  const near = nearest(question, among, limit, FOUND_FROM);
  const from = (near[0]?.score ?? 0) * FOUND_BESIDE_BEST;
  return near.filter(({ score }) => score >= from).map(({ id }) => id);
}

/**
 * The ideas that belong in an answer, best first. `likely` is how sure the
 * model is that the person wants to see it.
 */
export function chooseAnswers<T extends { likeness: number; likely: number }>(rated: T[]): T[] {
  const fit = ({ likeness, likely }: T) =>
    likeness + SURE_COUNTS * Math.log((likely + 0.001) / (1 - likely + 0.001));
  const sorted = [...rated].sort((a, b) => fit(b) - fit(a));
  const [best] = sorted;
  if (!best) return [];
  const from = Math.max(ANSWER_FROM, fit(best) - ANSWER_BESIDE_BEST);
  return sorted.filter((one) => fit(one) >= from).slice(0, FOUND);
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

/** What the models get to see of an idea. */
export interface Seen {
  title: string;
  notes: string[];
  /** What the person was talking about, if that is known. */
  about?: string | null;
}

/** What the model that finds ideas by meaning gets to read of an idea. */
export const meaningOf = ({ title, notes, about }: Seen) =>
  [about, title, ...notes].filter(Boolean).join("\n").slice(0, 2000);

/** The model reads this in front of an idea, such as "Idea A (Podcast)". */
export const withAbout = (name: string, { about }: Seen) => (about ? `${name} (${about})` : name);
