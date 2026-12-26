import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readWebPage } from "../../src/main/web/read";
import { type Fetch, searchDuckDuckGo } from "../../src/main/web/search";
import { searchTavily } from "../../src/main/web/tavily";
import { SavedWeb } from "../lab/research/pages";

const PAGE = "Wet grounds go moldy. Dry them for two days first.";
const signal = AbortSignal.timeout(20_000);
let folder: string;
const servers: Server[] = [];
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), "web-"))));
afterEach(() => {
  rmSync(folder, { recursive: true });
  for (const server of servers.splice(0)) server.close();
});

async function serve(answer: RequestListener): Promise<string> {
  const server = createServer(answer);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("searches and pages come from the web once, and then from the folder", async () => {
  let asked = 0;
  const address: string = await serve(({ url }, response) => {
    asked++;
    response.setHeader("content-type", "text/html");
    if (url!.startsWith("/page")) {
      response.end(
        `<title>Soap</title><article><p>${PAGE} ${"More of it. ".repeat(40)}</p></article>`,
      );
      return;
    }
    const link = encodeURIComponent(`${address}/page`);
    response.end(
      `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=${link}">Soap</a></div>`,
    );
  });
  const search = (words: string) => searchDuckDuckGo(words, { fetch, url: `${address}/`, signal });
  for (let run = 0; run < 2; run++) {
    const web = new SavedWeb(folder, signal, search, true);
    const [found] = await web.search("coffee soap");
    expect((await web.open(found!.url))?.text).toContain("Wet grounds go moldy.");
    expect(await web.open("http://127.0.0.1:1/gone")).toBeNull();
    expect(web.count).toEqual({ searches: 1, pages: 2, unreadable: 1, fresh: run ? 0 : 3 });
  }
  expect(asked).toBe(2);
});

test("pages in the home network are not opened", async () => {
  const address = await serve((_request, response) => response.end("<p>The router</p>"));
  await expect(readWebPage(address, { signal })).rejects.toThrow("private network");
});

test("an answer for programs is read, and cut to what matters", async () => {
  const answer = { name: "soap", version: "2.1.0", files: Array(50).fill("x".repeat(500)) };
  const address = await serve((_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(answer));
  });
  const options = { signal, allowLocal: true };
  expect(await readWebPage(address, options)).toBeNull();
  const page = await readWebPage(address, { ...options, anyText: true });
  expect(page!.text).toContain('"version": "2.1.0"');
  expect(page!.text.length).toBeLessThan(1_000);
});

test("DuckDuckGo taking the app for a robot is not the same as finding nothing", async () => {
  const answer =
    (status: number, html: string): Fetch =>
    () =>
      Promise.resolve(new Response(html, { status }));
  const search = (fetch: Fetch) =>
    searchDuckDuckGo("soap", { fetch, url: "https://x.example", signal });
  await expect(search(answer(202, "<div class=anomaly-modal></div>"))).rejects.toThrow("refusing");
  expect(await search(answer(200, "<div class=no-results></div>"))).toEqual([]);
});

function tavily(status: number, body: unknown, key: string | null = "tvly-secret") {
  const sent: RequestInit[] = [];
  const pretend: Fetch = (_url, init) => {
    sent.push(init);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  const options = { fetch: pretend, url: "https://api.example/search", signal, key };
  return { sent, found: searchTavily("coffee soap", options) };
}

test("Tavily gets the key and the words, and nothing else", async () => {
  const { found, sent } = tavily(200, {
    results: [
      { title: "Soap", url: "https://pages.example/read", content: "Dry   the grounds." },
      { title: "No address", url: "javascript:alert(1)" },
      null,
    ],
  });
  expect(await found).toEqual([
    { title: "Soap", url: "https://pages.example/read", about: "Dry the grounds." },
  ]);
  expect(sent[0]!.headers).toMatchObject({ Authorization: "Bearer tvly-secret" });
  expect(JSON.parse(sent[0]!.body as string)).toEqual({
    query: "coffee soap",
    search_depth: "basic",
    max_results: 8,
  });
});

test("without a key, Tavily is asked for its free searches", async () => {
  const { found, sent } = tavily(200, { results: [] }, null);
  expect(await found).toEqual([]);
  expect(sent[0]!.headers).toEqual({
    "Content-Type": "application/json",
    "X-Tavily-Access-Mode": "keyless",
  });
});

test.each([
  [401, "does not accept this key"],
  [429, "used up"],
  [432, "used up"],
  [500, "error 500"],
])("error %i from Tavily is explained without showing the key", async (status, words) => {
  const problem = await tavily(status, { detail: "tvly-secret is bad" }).found.catch(String);
  expect(problem).toContain(words);
  expect(problem).not.toContain("tvly-secret");
});
