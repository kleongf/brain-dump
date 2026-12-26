import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as after } from "node:timers/promises";
import type { Web } from "../../../src/main/graph/look";
import { WebError } from "../../../src/main/web/error";
import { type Page, readWebPage } from "../../../src/main/web/read";
import type { FoundPage } from "../../../src/main/web/search";

/** So that the search service does not take the trial for an attack. */
const BETWEEN_SEARCHES_MS = 5_000;

/**
 * The real web, but everything is saved the first time. Each run then sees the
 * same results and pages, and only the model makes a difference.
 */
export class SavedWeb implements Web {
  private last = 0;
  /** What was asked of the web, and how often it was not in the folder yet. */
  readonly count = { searches: 0, pages: 0, unreadable: 0, fresh: 0 };

  constructor(
    private readonly folder: string,
    private readonly signal: AbortSignal,
    private readonly searchWeb: (words: string, signal: AbortSignal) => Promise<FoundPage[]>,
    private readonly allowLocal = false,
  ) {
    mkdirSync(folder, { recursive: true });
  }

  search = (words: string): Promise<FoundPage[]> => {
    this.count.searches++;
    return this.saved(`search ${words.toLowerCase()}`, async () => {
      if (!this.allowLocal) await after(this.last + BETWEEN_SEARCHES_MS - Date.now());
      this.last = Date.now();
      return this.searchWeb(words, this.signal);
    });
  };

  open = async (url: string): Promise<Page | null> => {
    this.count.pages++;
    const page = await this.saved(`page ${url}`, async () => {
      try {
        const { signal, allowLocal } = this;
        return await readWebPage(url, { signal, allowLocal });
      } catch (error) {
        // It would fail again. Anything that is not the page's fault ends the trial.
        this.signal.throwIfAborted();
        if (!(error instanceof WebError)) console.error(`${url}: ${String(error)}`);
        return null;
      }
    });
    if (!page) this.count.unreadable++;
    return page;
  };

  async saved<T>(key: string, load: () => Promise<T>): Promise<T> {
    const name = createHash("sha256").update(key).digest("hex").slice(0, 24);
    const file = join(this.folder, `${name}.json`);
    if (existsSync(file)) return (JSON.parse(readFileSync(file, "utf8")) as { value: T }).value;
    this.count.fresh++;
    const value = await load();
    writeFileSync(file, JSON.stringify({ key, value }));
    return value;
  }
}

/**
 * Results that somebody looked up elsewhere, as a JSON file of words and what
 * they find. What is missing is listed beside it, for when no search service
 * lets a trial do so many searches.
 */
export function resultsIn(path: string): (words: string) => Promise<FoundPage[]> {
  const results = existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, FoundPage[]>)
    : {};
  return (words) => {
    const found = results[words.toLowerCase()];
    return found ? Promise.resolve(found) : Promise.reject(new WebError(`No results: ${words}`));
  };
}

/** Whatever is looked for, there is only this one page. */
export function onlyPage(title: string, text: string): Web {
  const url = "https://pages.example/read";
  const about = text.slice(0, 160);
  return {
    search: () => Promise.resolve([{ title, url, about }]),
    open: () => Promise.resolve({ title, url, text }),
  };
}
