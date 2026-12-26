import { parseAddress } from "./addresses";
import { cleanForPrompt, cleanLine } from "./clean";
import { download } from "./download";
import { decodeHtml, readHtml } from "./read-html";

export interface Page {
  title: string;
  /** After any redirects. */
  url: string;
  text: string;
}

/** Null if it is no page with text. Throws a WebError if it cannot be opened. */
export async function readWebPage(
  address: string,
  options: { signal: AbortSignal; allowLocal?: boolean; anyText?: boolean },
): Promise<Page | null> {
  const from = parseAddress(address);
  if (!from) return null;
  const { type, bytes, url } = await download(from, options);
  if (options.anyText && /json|text\/(plain|csv)/.test(type)) {
    const plain = decodeHtml(bytes, type);
    const text = cleanForPrompt(type.includes("json") ? shortJson(plain) : plain).trim();
    return text ? { title: "", url, text } : null;
  }
  if (type && !type.includes("html")) return null;
  const { title, text } = await readHtml(decodeHtml(bytes, type), url);
  const clean = cleanForPrompt(text).trim();
  return clean ? { title: cleanLine(title, 100), url, text: clean } : null;
}

const LONGEST_VALUE = 120;
const MOST_ENTRIES = 40;
const MOST_IN_LIST = 5;

/** Answers for programs can be huge, and mostly the same thing many times. */
export function shortJson(text: string): string {
  const shorten = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.length > LONGEST_VALUE ? `${value.slice(0, LONGEST_VALUE)}…` : value;
    }
    if (Array.isArray(value)) return value.slice(0, MOST_IN_LIST).map(shorten);
    if (typeof value !== "object" || !value) return value;
    const entries = Object.entries(value).slice(0, MOST_ENTRIES);
    return Object.fromEntries(entries.map(([key, one]) => [key, shorten(one)]));
  };
  try {
    return JSON.stringify(shorten(JSON.parse(text)), null, 1);
  } catch {
    return text;
  }
}
