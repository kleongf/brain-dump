/** A piece of a dump. `start` and `end` count its characters. */
export interface Sentence {
  start: number;
  end: number;
  text: string;
}

/** Longer than this, a sentence is cut, because it holds more than one idea. */
const LONGEST = 280;

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
/** Their dot does not end a sentence, but the system thinks so. */
const SHORT = /\b(?:mr|mrs|ms|dr|prof|st|vs|approx)\.\s*$/i;

function* cutLine(line: string): Generator<{ segment: string; index: number }> {
  let waiting: { segment: string; index: number } | null = null;
  for (const { segment, index } of sentences.segment(line)) {
    waiting = waiting
      ? { segment: waiting.segment + segment, index: waiting.index }
      : { segment, index };
    if (SHORT.test(segment)) continue;
    yield waiting;
    waiting = null;
  }
  if (waiting) yield waiting;
}

/**
 * Cut a dump into sentences and lines. The model says which of them an idea
 * came from, instead of quoting them. That is quicker to write, and a passage
 * is then always word for word.
 */
export function cutSentences(text: string): Sentence[] {
  const found: Sentence[] = [];
  const add = (from: number, to: number) => {
    const piece = text.slice(from, to);
    const start = from + (piece.length - piece.trimStart().length);
    const end = from + piece.trimEnd().length;
    if (end > start) found.push({ start, end, text: text.slice(start, end) });
  };
  for (const line of text.matchAll(/[^\n]+/g)) {
    for (const { segment, index } of cutLine(line[0])) {
      let from = line.index + index;
      const to = from + segment.length;
      while (to - from > LONGEST) {
        const piece = text.slice(from, from + LONGEST);
        const cut = [", ", "; ", " "]
          .map((mark) => piece.lastIndexOf(mark) + mark.length)
          .find((end) => end > LONGEST / 3);
        add(from, from + (cut ?? LONGEST));
        from += cut ?? LONGEST;
      }
      add(from, to);
    }
  }
  return found;
}

/** Sentences next to each other become one passage. Numbers count from 1. */
export function passagesOf(all: Sentence[], numbers: number[]): { start: number; end: number }[] {
  const passages: { start: number; end: number; last: number }[] = [];
  for (const number of [...new Set(numbers)].sort((a, b) => a - b)) {
    const { start, end } = all[number - 1]!;
    const before = passages.at(-1);
    if (before?.last === number - 1) Object.assign(before, { end, last: number });
    else passages.push({ start, end, last: number });
  }
  return passages.map(({ start, end }) => ({ start, end }));
}
