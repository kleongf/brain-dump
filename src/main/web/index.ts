import type { SearchService } from "@shared/settings";
import type { Web } from "../graph/look";
import type { PageJob, PageResult } from "./page-worker";
import createWorker from "./page-worker?nodeWorker";
import type { Page } from "./read";
import { DUCKDUCKGO_URL, type Fetch, type FoundPage, searchDuckDuckGo } from "./search";
import { searchTavily, TAVILY_URL } from "./tavily";

const TIME_LIMIT_MS = 40_000;

/** Tests bring a website of their own, which stands for all of these. */
export interface Places {
  duckduckgo: string;
  tavily: string;
  /** Whether pages on this Mac may be opened. */
  allowLocal: boolean;
}

export function placesIn(website: string | undefined): Places {
  if (!website) return { duckduckgo: DUCKDUCKGO_URL, tavily: TAVILY_URL, allowLocal: false };
  return {
    duckduckgo: `${website}/duckduckgo`,
    tavily: `${website}/tavily`,
    allowLocal: true,
  };
}

export function searchWith(
  service: SearchService,
  words: string,
  options: { key: string | null; fetch: Fetch; places: Places; signal: AbortSignal },
): Promise<FoundPage[]> {
  const { places, ...rest } = options;
  // A new service needs a function like these, which turns its answer into
  // title, address, and description, and a line in SEARCH_SERVICES.
  return service === "tavily"
    ? searchTavily(words, { ...rest, url: places.tavily })
    : searchDuckDuckGo(words, { ...rest, url: places.duckduckgo });
}

export function openWeb(
  search: (words: string) => Promise<FoundPage[]>,
  { allowLocal }: Places,
  signal: AbortSignal,
): Web {
  return { search, open: (address) => openInBackground({ address, allowLocal }, signal) };
}

/** A page that the user names, of any kind that has text. */
export const openNamed = (address: string, { allowLocal }: Places, signal: AbortSignal) =>
  openInBackground({ address, allowLocal, anyText: true }, signal);

/** In a thread of its own, so that a big or broken page cannot freeze the app. */
function openInBackground(job: PageJob, signal: AbortSignal): Promise<Page | null> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = createWorker({ workerData: job });
    const end = () => void worker.terminate();
    const stop = () => {
      reject(signal.reason as Error);
      end();
    };
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(end, TIME_LIMIT_MS);
    worker.once("message", (page: PageResult) => {
      resolve(page);
      end();
    });
    // Without this, a page that breaks the reader would end the app.
    worker.once("error", end);
    worker.once("exit", () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      // Does nothing if there was already a result.
      resolve(null);
    });
  });
}
