/**
 * The model gets a sum wrong in many ways, but right in only one. So several
 * programs for the same thing are run, and what most of them say is taken. In a
 * trial with 13 ideas, that got 9 right, and one program alone 3.
 */
export interface Vote {
  /** Which output won. */
  winner: number;
  /** How many outputs say the same as it, with itself. */
  same: number;
}

function numbersIn(text: string): number[] {
  const plain = text.replace(/(\d),(?=\d{3}\b)/g, "$1");
  return [...plain.matchAll(/\d+(?:\.\d+)?/g)].map(([number]) => Number(number));
}

/** 341.18 and 341.2 are one number, and 14 and 14.8 are two. */
const isSame = (a: number, b: number) => Math.abs(a - b) <= 0.005 * Math.max(a, b);

/** The numbers that it found out, and not those that it only repeats from the idea. */
function foundIn(output: string, known: number[]): number[] {
  const lines = output.trim().split("\n");
  // The last line is the answer, unless it is only a remark.
  const all =
    lines
      .toReversed()
      .map(numbersIn)
      .find((numbers) => numbers.length > 0) ?? [];
  const own = all.filter((number) => !known.some((one) => isSame(one, number)));
  return own.length ? own : all;
}

/** From 0 for no number in common to 1 for all of them. */
function sharedBy(a: number[], b: number[]): number {
  const shared = a.filter((number) => b.some((one) => isSame(one, number)));
  return shared.length / Math.max(a.length, b.length, 1);
}

/** One may say more than the other. If both say much, most of it has to be the same. */
function agree(a: number[], b: number[]): boolean {
  const [few, many] = a.length < b.length ? [a, b] : [b, a];
  const shared = few.filter((number) => many.some((one) => isSame(one, number)));
  return few.length > 0 && shared.length > (few.length > 2 ? few.length * 0.6 : 0);
}

/** Null if there are no numbers that could be compared. */
export function vote(outputs: string[], idea: string): Vote | null {
  const known = numbersIn(idea);
  const found = outputs.map((output) => foundIn(output, known));
  if (found.every((numbers) => !numbers.length)) return null;
  const same = found.map((one) => found.filter((other) => agree(one, other)).length);
  // Of those with as many votes, the one whose numbers come up most often.
  const shared = found.map((one) => found.reduce((sum, other) => sum + sharedBy(one, other), 0));
  const most = Math.max(...same);
  const best = Math.max(...shared.filter((_, index) => same[index] === most));
  const winner = same.findIndex((votes, index) => votes === most && shared[index] === best);
  return { winner, same: most };
}
