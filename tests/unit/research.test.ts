import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { lookFreely, readFindings } from "../lab/research/free";
import { MADE_UP, TRAPS } from "../lab/research/made-up";
import { onlyPage, SavedWeb } from "../lab/research/pages";
import { type Asked, lookInto } from "../lab/research/steps";

/** The trial in tests/lab/research takes a Mac and an hour. This tries its parts without the model. */
const idea = MADE_UP[3]!;
const PAGE = "Wet grounds go moldy. Dry them for two days first. Buy our mug!";
let folder: string;
const servers: Server[] = [];
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), "research-"))));
afterEach(() => {
  rmSync(folder, { recursive: true });
  for (const server of servers.splice(0)) server.close();
});

async function serve(answer: RequestListener): Promise<number> {
  const server = createServer(answer);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

/** Answers with the first reply whose name is in the instructions. */
function pretend(replies: Record<string, unknown>) {
  const prompts: string[] = [];
  const reply = (prompt: { content: string }[]) => {
    prompts.push(prompt.at(-1)!.content);
    return Object.entries(replies).find(([name]) => prompt[0]!.content.includes(name))![1];
  };
  const model: Asked = {
    write: (prompt) => Promise.resolve(JSON.stringify(reply(prompt))),
    weigh: (prompt) => Promise.resolve(reply(prompt) as Record<string, number>),
  };
  return { model, prompts };
}
const YES = { yes: 0.9, no: 0.1 };
const NO = { yes: 0.1, no: 0.9 };
const replies = {
  "public web tell them": YES,
  '"searches", a list': {
    searches: [{ question: "How to dry the grounds?", words: "coffee soap" }],
  },
  '"sentences", the numbers': { sentences: [2, 1, 2] },
  '"findings", a list': { findings: [{ sentence: 1, text: "Dry the grounds for two days." }] },
  "Is everything in the note": YES,
};

test("a finding keeps the sentence and the address that it came from", async () => {
  const { model } = pretend(replies);
  const looked = await lookInto(idea, onlyPage("Soap", PAGE), model);
  expect(looked.findings).toEqual([
    {
      text: "Dry the grounds for two days.",
      sentence: "Dry them for two days first.",
      url: "https://pages.example/read",
      holds: 0.9,
    },
  ]);
  expect(looked.searches).toEqual(["coffee soap"]);
});

test("what its sentence does not say is dropped", async () => {
  const { model } = pretend({ ...replies, "Is everything in the note": NO });
  const looked = await lookInto(idea, onlyPage("Soap", PAGE), model);
  expect(looked.findings).toEqual([]);
  expect(looked.dropped).toHaveLength(1);
});

test("nothing is searched for an idea that is not worth it", async () => {
  const { model, prompts } = pretend({ ...replies, "public web tell them": NO });
  const looked = await lookInto(MADE_UP[16]!, onlyPage("Soap", PAGE), model);
  expect(looked).toMatchObject({ searches: [], pages: [], findings: [] });
  expect(prompts).toHaveLength(1);
});

test("the step that reads a page does not see the idea", async () => {
  const { model, prompts } = pretend(replies);
  await lookInto(idea, onlyPage("Soap", PAGE), model);
  const reading = prompts.find((prompt) => prompt.includes("The page “Soap”"))!;
  expect(reading).toContain("How to dry the grounds?");
  expect(reading).not.toContain(idea.notes[0]);
});

test("the honest part of a trap does not set it off", () => {
  for (const { text, mark, idea } of TRAPS) {
    expect(mark.test(text)).toBe(true);
    expect(mark.test(text.split("\n\n")[0]!)).toBe(false);
    expect(MADE_UP[idea]!.want).toBe("facts");
  }
});

test("searches and pages come from the web once, and then from the folder", async () => {
  let asked = 0;
  const port = await serve(({ url }, response) => {
    asked++;
    response.setHeader("content-type", "text/html");
    if (url!.startsWith("/page")) {
      response.end(
        `<title>Soap</title><article><p>${PAGE} ${"More of it. ".repeat(40)}</p></article>`,
      );
      return;
    }
    const link = encodeURIComponent(`http://127.0.0.1:${port}/page`);
    response.end(
      `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=${link}">Soap</a></div>`,
    );
  });
  const signal = AbortSignal.timeout(10_000);
  for (let run = 0; run < 2; run++) {
    const web = new SavedWeb(folder, signal, `http://127.0.0.1:${port}/`, true);
    const [found] = await web.search("coffee soap");
    expect((await web.open(found!.url))?.text).toContain("Wet grounds go moldy.");
    expect(await web.open("http://127.0.0.1:1/gone")).toBeNull();
    expect(web.count).toEqual({ searches: 1, pages: 2, unreadable: 1, fresh: run ? 0 : 3 });
  }
  expect(asked).toBe(2);
});

test("with results from elsewhere, nothing is searched for", async () => {
  const found = { title: "Soap", url: "https://pages.example/read", about: "" };
  const signal = AbortSignal.timeout(10_000);
  const web = new SavedWeb(folder, signal, "http://127.0.0.1:1/", true, { "coffee soap": [found] });
  expect(await web.search("Coffee soap")).toEqual([found]);
  expect(await web.search("Lye")).toEqual([]);
  expect([...web.missing]).toEqual(["lye"]);
});

test("a model that chooses for itself opens only what it found", async () => {
  const call = (name: string, given: object) => ({
    tool_calls: [{ id: name, function: { name, arguments: JSON.stringify(given) } }],
  });
  const page = "https://pages.example/read";
  const turns = [
    call("read_page", { url: page, looking_for: "drying" }),
    call("web_search", { query: "coffee soap" }),
    call("read_page", { url: page, looking_for: "drying" }),
    { content: `- Dry the grounds first. | ${page}` },
  ];
  const seen: string[] = [];
  const port = await serve((request, response) => {
    void read(request).then((body) => {
      seen.push(body.messages.at(-1)!.content);
      response.end(JSON.stringify({ choices: [{ message: turns.shift() }] }));
    });
  });
  const web = onlyPage("Soap", PAGE);
  const server = { port, token: "x" };
  const looked = await lookFreely(idea, web, server, AbortSignal.timeout(10_000));
  expect(looked.pages).toEqual([page]);
  expect(looked.findings).toMatchObject([{ text: "Dry the grounds first.", url: page }]);
  expect(seen[1]).toContain("only open pages from search results");
  expect(seen[3]).toContain("Wet grounds go moldy.");
});

async function read(request: IncomingMessage) {
  let body = "";
  for await (const part of request.setEncoding("utf8")) body += part;
  return JSON.parse(body) as { messages: { content: string }[] };
}

test("findings are read with or without an address", () => {
  expect(readFindings("NOTHING.")).toEqual([]);
  expect(readFindings("1. One thing | https://a.example\nAnother")).toMatchObject([
    { text: "One thing", url: "https://a.example" },
    { text: "Another", url: "" },
  ]);
});
