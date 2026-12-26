/**
 * The model gets a sum wrong in many ways, but right in only one. So it is
 * worked out several times, and what most of the answers say is taken.
 */
export interface Vote {
  /** Which answers say the same as the one that won, with the one that says it best first. */
  same: number[];
}

/** What an answer says, as far as one can compare it. */
interface Said {
  numbers: number[];
  month: string | null;
  verdict: string | null;
}

function numbersIn(text: string): number[] {
  const plain = text.replace(/(\d),(?=\d{3}\b)/g, "$1");
  // A minus counts, but a dash between two words or numbers does not.
  return [...plain.matchAll(/(?<![\w-])[-−]?\d+(?:\.\d+)?|\d+(?:\.\d+)?/g)].map(([number]) =>
    Number(number.replace("−", "-")),
  );
}

/** 341.18 and 341.2 are one number, and 14 and 14.8 are two. */
const isSame = (a: number, b: number) =>
  Math.abs(a - b) <= 0.005 * Math.max(Math.abs(a), Math.abs(b));

const MONTH =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g;

/** Numbers and months that are only repeated from the idea do not count. */
function saidIn(answer: string, idea: string): Said {
  const known = numbersIn(idea);
  const lines = answer.trim().split("\n");
  // The last line is the answer, unless it is only a remark.
  const last = lines.findLast((line) => /\d/.test(line)) ?? lines.at(-1) ?? "";
  const own = numbersIn(last).filter((number) => !known.some((one) => isSame(one, number)));
  const months = [...last.matchAll(MONTH)].map(([month]) => month);
  return {
    numbers: own,
    month: months.find((month) => !idea.includes(month)) ?? null,
    verdict: /^\W*(yes|no)\b/i.exec(last)?.[1]!.toLowerCase() ?? null,
  };
}

/** From 0 for no number in common to 1 for all of them. */
function sharedBy(a: number[], b: number[]): number {
  const shared = a.filter((number) => b.some((one) => isSame(one, number)));
  return shared.length / Math.max(a.length, b.length, 1);
}

const differ = (a: string | null, b: string | null) => a !== null && b !== null && a !== b;
const match = (a: string | null, b: string | null) => a !== null && a === b;

function agree(a: Said, b: Said): boolean {
  if (differ(a.verdict, b.verdict) || differ(a.month, b.month)) return false;
  if (match(a.month, b.month)) return true;
  const [few, many] = [a.numbers, b.numbers].sort((one, other) => one.length - other.length);
  if (!few!.length) return match(a.verdict, b.verdict);
  // One may say more than the other. If both say much, most of it has to be the same.
  const shared = few!.filter((number) => many!.some((one) => isSame(one, number)));
  return shared.length > (few!.length > 2 ? few!.length * 0.6 : 0);
}

const saysNothing = ({ numbers, month, verdict }: Said) => !numbers.length && !month && !verdict;

/** Null if there is nothing that could be compared. */
export function vote(answers: string[], idea: string): Vote | null {
  const said = answers.map((answer) => saidIn(answer, idea));
  if (said.every(saysNothing)) return null;
  const groups = said.map((one, index) =>
    said.flatMap((other, place) => (place === index || agree(one, other) ? [place] : [])),
  );
  const most = Math.max(...groups.map(({ length }) => length));
  // Of those with as many votes, the one whose numbers come up most often.
  const shared = (index: number) =>
    groups[index]!.reduce(
      (sum, one) => sum + sharedBy(said[index]!.numbers, said[one]!.numbers),
      0,
    );
  const [best] = groups
    .flatMap((group, index) => (group.length === most && !saysNothing(said[index]!) ? [index] : []))
    .sort((a, b) => shared(b) - shared(a));
  if (best === undefined) return null;
  return { same: [best, ...groups[best]!.filter((index) => index !== best)] };
}
