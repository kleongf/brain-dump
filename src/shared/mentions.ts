/** How an answer names the ideas that it is based on: [1], or [1, 2]. */
const NAMED = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/**
 * The places in `found` of the ideas that an answer names, in the order in
 * which it names them. "The second one" is the second of these, whatever its
 * place was among the ideas that were found.
 */
export function namedIn(answer: string, found: number): number[] {
  const numbers = [...answer.matchAll(NAMED)].flatMap((match) => match[1]!.split(",").map(Number));
  return [...new Set(numbers)].filter((number) => number >= 1 && number <= found);
}

/** Gives the ideas in an answer other numbers. Those that get none are left out. */
export function renumber(answer: string, to: (number: number) => number | null): string {
  return answer.replace(/ ?\[(\d+(?:\s*,\s*\d+)*)\]/g, (all: string, list: string) => {
    const numbers = list.split(",").flatMap((number) => to(Number(number)) ?? []);
    if (!numbers.length) return "";
    return `${all.startsWith(" ") ? " " : ""}[${numbers.join(", ")}]`;
  });
}
