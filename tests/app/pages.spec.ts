import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type App, expect, test } from "./app";

const ARTICLE = `<!doctype html><html><head><title>Old harbours</title>
<script>document.title = "A script ran"</script></head><body>
<nav><a href="/">Home</a> <a href="/shop">Buy our calendar</a></nav>
<article><h1>Old harbours</h1>
<p>Every harbour needs a lighthouse, and most
of the old ones burned wood.<sup><a href="#1">[1]</a></sup> Caf\xe9s came much later, when the fishing boats had left.</p>
<p>Lighthouse keepers wrote down the weather four times a day. Their logbooks are
still used to study storms, because nobody else measured so patiently.</p>
<div><h2>See also</h2></div><ul><li>List of piers</li></ul>
<h2>References</h2><h3>Sources</h3><ol><li>Retrieved in May 2023 from a library.</li></ol>
<h2>Walls</h2><p>A harbour wall is built from the sea side first.<br>Divers set the lowest stones by hand.</p>
<h2>External links</h2><p>Official website of the pier</p></article><footer>Cookies and imprint</footer></body></html>`;

const website = createServer((request, response) => {
  const page = (type: string, content: string | Buffer) =>
    void response.writeHead(200, { "content-type": type }).end(content);
  switch (request.url) {
    case "/harbours":
      // As old pages are written, to see that accents survive.
      return page("text/html; charset=iso-8859-1", Buffer.from(ARTICLE, "latin1"));
    case "/moved":
      return void response.writeHead(302, { location: "/harbours" }).end();
    case "/files/harbour.pdf":
      return page("application/pdf", readFileSync("tests/files/harbour.pdf"));
    case "/app":
      return page("text/html", "<title>App</title><div id=root></div><script>start()</script>");
    case "/members":
      return void response.writeHead(403).end();
    default:
      return void response.writeHead(404).end();
  }
});
const address = (path: string) =>
  `http://127.0.0.1:${(website.address() as AddressInfo).port}${path}`;

test.beforeAll(() => new Promise<void>((resolve) => website.listen(0, "127.0.0.1", resolve)));
test.afterAll(() => void website.close());

async function add(app: App, text: string) {
  await app.textBox.fill(text);
  await app.textBox.press("Enter");
}

test("the link to a web page brings in its ideas, and leads back to it", async ({ app }, info) => {
  await app.open();
  await add(app, ` ${address("/moved")}\n`);
  const entry = app.entries.last();
  await expect(entry).toHaveAttribute("data-entry", "done");
  await expect(app.textBox).toHaveValue("");
  await expect(app.node("Old harbours")).toBeVisible();
  await entry.getByRole("button", { name: "Show its text" }).click();
  await expect(entry).toContainText(
    "most of the old ones burned wood. Cafés came much later, when the fishing boats had left.\n",
    { useInnerText: true },
  );
  await expect(entry).toContainText("the sea side first.\nDivers set", { useInnerText: true });
  await expect(entry).not.toContainText(
    /calendar|Cookies|script|\[1\]|piers|Retrieved|Sources|Official/,
  );

  // All of its ideas are linked to the page.
  const { nodes, edges } = await app.graph();
  const page = nodes.find(({ kind }) => kind === "source")!;
  expect(page).toMatchObject({ title: "Old harbours", address: address("/moved") });
  expect(edges.filter(({ reason }) => reason === "from this page")).toHaveLength(nodes.length - 1);

  // The browser opens it. Here, what it would open is only noted down.
  await app.electron.evaluate(({ shell }) => {
    shell.openExternal = (url) => {
      (globalThis as { opened?: string }).opened = url;
      return Promise.resolve();
    };
  });
  await app.node("Old harbours").click();
  await app.page.screenshot({ path: info.outputPath("web-page.png") });
  await app.panel.getByRole("link", { name: "127.0.0.1" }).click();
  await expect
    .poll(() => app.electron.evaluate(() => (globalThis as { opened?: string }).opened))
    .toBe(address("/moved"));
});

test("a PDF on the web is read like a file", async ({ app }) => {
  await app.open();
  await add(app, address("/files/harbour.pdf"));
  await expect(app.entries.last()).toHaveAttribute("data-entry", "done");
  await expect(app.entries.last().getByRole("link", { name: "harbour.pdf" })).toBeVisible();
  await expect(app.node("harbour.pdf")).toBeVisible();
});

test("a link that does not work says why, and stays in the text box", async ({ app }) => {
  await app.open();
  for (const [link, problem] of [
    [address("/nothing"), "“127.0.0.1” has no such page (error 404)."],
    [address("/members"), "“127.0.0.1” does not show this page to the app."],
    [address("/app"), "The app finds no text on this page from “127.0.0.1”."],
    ["http://127.0.0.1:9/", "“127.0.0.1” could not be reached."],
  ] as const) {
    await add(app, link);
    await expect(app.page.getByText(problem)).toBeVisible();
    await expect(app.textBox).toHaveValue(link);
  }
  await expect(app.entries).toHaveCount(0);
});

test("a link among other words is only text", async ({ app }) => {
  await app.open();
  await app.dump(`Read ${address("/harbours")} again.`);
  const { nodes } = await app.graph();
  expect(nodes.map(({ kind }) => kind)).toEqual(["idea"]);
});
