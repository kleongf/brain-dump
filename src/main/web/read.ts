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
  options: { signal: AbortSignal; allowLocal?: boolean },
): Promise<Page | null> {
  const from = parseAddress(address);
  if (!from) return null;
  const { type, bytes, url } = await download(from, options);
  if (type && !type.includes("html")) return null;
  const { title, text } = await readHtml(decodeHtml(bytes, type), url);
  const clean = cleanForPrompt(text).trim();
  return clean ? { title: cleanLine(title, 100), url, text: clean } : null;
}
