import { parseAddress } from "./addresses";
import { cleanLine } from "./clean";
import { SearchRefused } from "./error";
import { type FoundPage, MAX_RESULTS, OFFLINE, type SearchOptions, TIME_LIMIT_MS } from "./search";

export const TAVILY_URL = "https://api.tavily.com/search";

/** Search with Tavily. Without a key it answers too, but not as often. */
export async function searchTavily(
  query: string,
  { fetch, url, signal, key }: SearchOptions & { key: string | null },
): Promise<FoundPage[]> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: `Bearer ${key}` } : { "X-Tavily-Access-Mode": "keyless" }),
      },
      body: JSON.stringify({ query, search_depth: "basic", max_results: MAX_RESULTS }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIME_LIMIT_MS)]),
    });
    answer = await response.json().catch(() => null);
  } catch (error) {
    signal.throwIfAborted();
    throw new SearchRefused(OFFLINE, null, { cause: error });
  }
  const { status } = response;
  // Its own words are not shown, because they could hold the key.
  if (status === 401 || status === 403) throw new SearchRefused("Tavily does not accept this key.");
  if (status === 429 || status === 432 || status === 433) {
    const seconds = Number(response.headers.get("retry-after")) || null;
    throw new SearchRefused(
      key
        ? "The searches of your Tavily key are used up for now."
        : "Tavily answers only now and then without a key. You can paste one in the settings.",
      seconds,
    );
  }
  const { results } = (answer ?? {}) as { results?: unknown };
  if (!Array.isArray(results)) throw new SearchRefused(`The search failed with error ${status}.`);
  return results.flatMap((one: { title?: unknown; url?: unknown; content?: unknown } | null) => {
    const address = typeof one?.url === "string" ? parseAddress(one.url) : null;
    if (!address) return [];
    const line = (text: unknown, limit: number) =>
      typeof text === "string" ? cleanLine(text, limit) : "";
    return [{ title: line(one?.title, 100), url: address.href, about: line(one?.content, 200) }];
  });
}
