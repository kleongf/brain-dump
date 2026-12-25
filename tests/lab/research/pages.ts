import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as after } from "node:timers/promises";
import { cleanForPrompt, cleanLine } from "./web/clean";
import { download } from "./web/download";
import { WebError } from "./web/error";
import { decodeHtml, readHtml } from "./web/read-html";
import { type FoundPage, SEARCH_URL, searchWeb } from "./web/search";
import { parseAddress } from "./web/addresses";

export interface Page {
  title: string;
  url: string;
  text: string;
}

/** Where the trial looks things up. */
export interface Web {
  search(words: string): Promise<FoundPage[]>;
  /** Null if it cannot be read. */
  open(url: string): Promise<Page | null>;
}

/** So that the search service does not take the trial for an attack. */
const BETWEEN_SEARCHES_MS = 4_000;

/**
 * The real web, but everything is saved the first time. Each run then sees the
 * same results and pages, and only the model makes a difference.
 */
export class SavedWeb implements Web {
  private last = 0;
  /** Searches that `results` does not have. */
  readonly missing = new Set<string>();
  /** What was asked of the web, and how often it was not in the folder yet. */
  readonly count = { searches: 0, pages: 0, unreadable: 0, fresh: 0 };

  constructor(
    private readonly folder: string,
    private readonly signal: AbortSignal,
    private readonly searchUrl = SEARCH_URL,
    private readonly allowLocal = false,
    /** Results from elsewhere, for when the search service refuses. Nothing is then searched for. */
    private readonly results: Record<string, FoundPage[]> | null = null,
  ) {
    mkdirSync(folder, { recursive: true });
  }

  async search(words: string): Promise<FoundPage[]> {
    this.count.searches++;
    if (this.results) {
      const found = this.results[words.toLowerCase()];
      if (!found) this.missing.add(words.toLowerCase());
      return found ?? [];
    }
    return this.saved(`search ${words.toLowerCase()}`, async () => {
      if (!this.allowLocal) await after(this.last + BETWEEN_SEARCHES_MS - Date.now());
      this.last = Date.now();
      return searchWeb(words, { fetch, url: this.searchUrl, signal: this.signal });
    });
  }

  async open(url: string): Promise<Page | null> {
    this.count.pages++;
    const page = await this.saved(`page ${url}`, async () => {
      try {
        return await this.load(url);
      } catch (error) {
        // It would fail again. Anything that is not the page's fault ends the trial.
        this.signal.throwIfAborted();
        if (!(error instanceof WebError)) console.error(`${url}: ${String(error)}`);
        return null;
      }
    });
    if (!page) this.count.unreadable++;
    return page;
  }

  private async load(url: string): Promise<Page | null> {
    const address = parseAddress(url);
    if (!address) return null;
    const { signal, allowLocal } = this;
    const { type, bytes, url: end } = await download(address, { signal, allowLocal });
    if (type && !type.includes("html")) return null;
    const { title, text } = await readHtml(decodeHtml(bytes, type), end);
    const clean = cleanForPrompt(text).trim();
    return clean ? { title: cleanLine(title, 100), url: end, text: clean } : null;
  }

  private async saved<T>(key: string, load: () => Promise<T>): Promise<T> {
    const name = createHash("sha256").update(key).digest("hex").slice(0, 24);
    const file = join(this.folder, `${name}.json`);
    if (existsSync(file)) return (JSON.parse(readFileSync(file, "utf8")) as { value: T }).value;
    this.count.fresh++;
    const value = await load();
    writeFileSync(file, JSON.stringify({ key, value }));
    return value;
  }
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
