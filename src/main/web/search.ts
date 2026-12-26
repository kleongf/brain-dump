import { parseHTML } from "linkedom";
import { parseAddress } from "./addresses";
import { cleanLine } from "./clean";
import { SearchRefused } from "./error";

/** Needs no account or key. */
export const DUCKDUCKGO_URL = "https://html.duckduckgo.com/html/";

export const OFFLINE = "The search did not work. This Mac may be offline.";
export const TIME_LIMIT_MS = 15_000;
export const MAX_RESULTS = 8;

export interface FoundPage {
  title: string;
  url: string;
  about: string;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface SearchOptions {
  fetch: Fetch;
  /** Tests have a search service of their own. */
  url: string;
  signal: AbortSignal;
}

/** Search with DuckDuckGo's plain page, which is made for browsers without JavaScript. */
export async function searchDuckDuckGo(
  query: string,
  { fetch, url, signal }: SearchOptions,
): Promise<FoundPage[]> {
  let status: number;
  let html: string;
  try {
    const response = await fetch(`${url}?${new URLSearchParams({ q: query })}`, {
      credentials: "omit",
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIME_LIMIT_MS)]),
    });
    status = response.status;
    html = await response.text();
  } catch (error) {
    signal.throwIfAborted();
    throw new SearchRefused(OFFLINE, null, { cause: error });
  }
  const found = readResults(html);
  if (found.length) return found;
  // It answers 202 and shows a puzzle when it takes the app for a robot.
  if (status === 202 || /anomaly-modal|anomaly\.js/.test(html)) {
    throw new SearchRefused("DuckDuckGo is refusing searches from this Mac for now.");
  }
  if (status !== 200) throw new SearchRefused(`The search failed with error ${status}.`);
  // Its own words for "nothing found". Anything else means the page has changed.
  if (/no-results|no\s+results/i.test(html)) return [];
  throw new SearchRefused("The app could not make sense of the search results.");
}

export function readResults(html: string): FoundPage[] {
  const { document } = parseHTML(html);
  const found = new Map<string, FoundPage>();
  for (const result of document.querySelectorAll(".result:not(.result--ad)")) {
    const link = result.querySelector("a.result__a");
    const href = link?.getAttribute("href");
    if (!href || !URL.canParse(href, DUCKDUCKGO_URL)) continue;
    // Links lead through DuckDuckGo, with the real address inside.
    const through = new URL(href, DUCKDUCKGO_URL);
    const address = parseAddress(through.searchParams.get("uddg") ?? through.href);
    if (!address || address.hostname.endsWith("duckduckgo.com")) continue;
    found.set(address.href, {
      title: cleanLine(link!.textContent, 100),
      url: address.href,
      about: cleanLine(result.querySelector(".result__snippet")?.textContent ?? "", 200),
    });
    if (found.size === MAX_RESULTS) break;
  }
  return [...found.values()];
}
