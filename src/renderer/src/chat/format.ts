/** A stretch of text, or the numbers of ideas that it is based on. */
export type Words =
  | { text: string; look?: "code" }
  | { look: "strong" | "emphasis"; words: Words[] }
  | { ideas: number[] };

export interface Item {
  /** Null for a bullet point. */
  number: number | null;
  /** 0 for the outermost points. */
  depth: number;
  words: Words[];
}

export type Block =
  | { type: "text"; words: Words[] }
  | { type: "heading"; words: Words[] }
  | { type: "list"; items: Item[] };

const HEADING = /^#{1,6}\s+(.+?)\s*#*$/;
const POINT = /^(\s*)(?:[-*•–]|(\d{1,3})[.)])\s+(.*)$/;
const MARKS =
  /\*\*(?=\S)(.+?)\*\*|(?<![\w*])\*(?![\s*])([^*\n]+?)(?<!\s)\*(?![\w*])|`([^`\n]+)`|\[(\d+(?:\s*,\s*\d+)*)\]/gs;

/**
 * Reads the few parts of Markdown that the model uses. Anything else stays as
 * it was written, and nothing in it can become part of the page.
 */
export function readBlocks(answer: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  /** How far the points of the open list are indented, outermost first. */
  let indents: number[] = [];
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ type: "text", words: readWords(paragraph.join("\n")) });
    paragraph = [];
  };
  for (const line of answer.split("\n")) {
    const heading = HEADING.exec(line);
    const point = POINT.exec(line);
    if (!line.trim()) {
      // A list may go on after an empty line.
      endParagraph();
    } else if (heading) {
      endParagraph();
      blocks.push({ type: "heading", words: readWords(heading[1]!) });
    } else if (point) {
      endParagraph();
      const [, space, number, text] = point;
      const last = blocks.at(-1);
      const list = last?.type === "list" ? last : { type: "list" as const, items: [] };
      if (list !== last) {
        blocks.push(list);
        indents = [];
      }
      const indent = space!.length;
      indents = [...indents.filter((other) => other < indent), indent];
      list.items.push({
        number: number ? Number(number) : null,
        depth: indents.length - 1,
        words: readWords(text!),
      });
    } else {
      paragraph.push(line.trim());
    }
  }
  endParagraph();
  return blocks;
}

function readWords(text: string): Words[] {
  const words: Words[] = [];
  let end = 0;
  const plain = (part: string) => {
    // Half of a pair, whose other half is still being written.
    const shown = part.replace(/(^|\s)\*\*(?=\S|$)/g, "$1");
    if (shown) words.push({ text: shown });
  };
  for (const match of text.matchAll(MARKS)) {
    const [all, strong, emphasis, code, ideas] = match;
    plain(text.slice(end, match.index));
    end = match.index + all.length;
    if (strong) words.push({ look: "strong", words: readWords(strong) });
    else if (emphasis) words.push({ look: "emphasis", words: readWords(emphasis) });
    else if (code) words.push({ look: "code", text: code });
    else words.push({ ideas: ideas!.split(",").map(Number) });
  }
  plain(text.slice(end));
  return words;
}
