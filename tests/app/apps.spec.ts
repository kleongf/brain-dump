import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { AppSetup } from "../../src/shared/types";
import { type App, test as base, expect } from "./app";
import { seed } from "./sample";

interface Server {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/** Another AI app, which connects as the copied settings say. */
class OtherApp {
  readonly client: Client;

  /** Apps of before the middle of 2026 introduce themselves once, and later ones each time. */
  constructor(mode: "legacy" | { pin: string } = "legacy") {
    const app = { name: "test-app", title: "Test App", version: "1" };
    this.client = new Client(app, { versionNegotiation: { mode } });
  }

  async connect({ command, args, env }: Server): Promise<void> {
    const path = process.env.PATH!;
    const transport = new StdioClientTransport({ command, args, env: { PATH: path, ...env } });
    await this.client.connect(transport);
  }

  async call(name: string, input: Record<string, unknown> = {}) {
    const { content, isError } = await this.client.callTool({ name, arguments: input });
    const [first] = content;
    return { text: first?.type === "text" ? first.text : "", failed: isError === true };
  }
}

const test = base.extend<{ other: OtherApp }>({
  // eslint-disable-next-line no-empty-pattern
  other: async ({}, provide) => {
    const other = new OtherApp();
    await provide(other);
    await other.client.close();
  },
});

const setupOf = (app: App): Promise<AppSetup> =>
  app.page.evaluate(() => window.brain.getAppSetup());
async function serverOf(app: App): Promise<Server> {
  const { other } = await setupOf(app);
  return (JSON.parse(other) as { mcpServers: Record<string, Server> }).mcpServers["brain-dump"]!;
}
const allow = (app: App, space: string) =>
  app.page.getByRole("switch", { name: `Other AI apps may read ${space}` }).click();
const idOf = (text: string, title: string) =>
  text
    .split("\n")
    .find((line) => line.includes(title))!
    .match(/\[([^\]]+)\]$/)![1]!;

test("another app finds and reads ideas, only in the chosen spaces, and the user sees it", async ({
  app,
  other,
}) => {
  await app.open();
  await app.dump("Grow tomatoes on the balcony. Tomatoes like coffee.");
  await app.newSpace("Diary");
  await app.dump("Tomatoes make me sad.");
  const secret = (
    await app.graph(await app.page.evaluate(async () => (await window.brain.listSpaces())[0]!.id))
  ).nodes[0]!;

  // It can be connected before anything may be read, and says what to do.
  const server = await serverOf(app);
  await other.connect(server);
  const { tools } = await other.client.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    "list_spaces",
    "find_ideas",
    "list_ideas",
    "read_ideas",
  ]);
  expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(true);
  expect(existsSync(join(app.dataFolder, "apps.sock"))).toBe(false);
  const closed = await other.call("list_spaces");
  expect(closed.failed).toBe(true);
  expect(closed.text).toContain("Other AI apps");

  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  await expect(app.page.getByText("Nothing yet.")).toBeVisible();
  await expect.poll(async () => (await other.call("list_spaces")).failed).toBe(false);
  const spaces = await other.call("list_spaces");
  expect(spaces.text).toContain("## Overall\n2 ideas, 1 link");
  expect(spaces.text).not.toContain("Diary");

  const found = await other.call("find_ideas", { text: "tomatoes" });
  expect(found.text).toContain("Grow tomatoes on the balcony");
  expect(found.text).not.toContain("sad");
  const id = idOf(found.text, "Grow tomatoes");
  const read = await other.call("read_ideas", { ids: [id, secret.id] });
  expect(read.text).toContain("# Grow tomatoes on the balcony");
  expect(read.text).toContain("Linked to:\n- Tomatoes like coffee");
  expect(read.text).toContain("> Grow tomatoes on the balcony.");
  expect(read.text).not.toContain("sad");
  expect(await other.call("read_ideas", { ids: [secret.id] })).toMatchObject({ failed: true });
  const refused = await other.call("list_ideas", { space: "Diary" });
  expect(refused).toMatchObject({ failed: true });
  expect(refused.text).toContain("You may read: “Overall”.");

  // Everything that it got is in a list, and nothing that it did not get.
  await expect(app.page.getByText(/^Last by Test App\. Today, /)).toBeVisible();
  await app.page.getByRole("button", { name: "Show", exact: true }).click();
  const list = app.page.getByRole("list", { name: "Read by other AI apps" });
  await expect(list.locator("> li").first()).toContainText("Everything about a few ideas");
  await list.locator("summary").first().click();
  await expect(list.locator("> li").first()).toContainText("Tomatoes like coffee");
  await expect(list.locator("> li").nth(1)).toContainText("Ideas about “tomatoes”");
  await expect(list).not.toContainText("sad");
  await app.page.getByRole("dialog").getByRole("button", { name: "Clear" }).click();
  await expect(list.locator("> li")).toHaveCount(0);
  await app.page.keyboard.press("Escape");

  // Turned off, it ends at once.
  await allow(app, "Overall");
  await expect
    .poll(async () => (await other.call("find_ideas", { text: "coffee" })).failed)
    .toBe(true);
  expect(existsSync(join(app.dataFolder, "apps.sock"))).toBe(false);
  await allow(app, "Diary");
  await expect
    .poll(async () => (await other.call("find_ideas", { text: "tomatoes" })).text)
    .toContain("sad");

  // It stays connected while Brain Dump is closed and opened again.
  await app.close();
  expect((await other.call("list_spaces")).failed).toBe(true);
  await app.open();
  const again = await other.call("list_ideas", { space: "diary" });
  expect(again.text).toContain("1 to 1 of 1");
  expect(again.text).toContain("Tomatoes make me sad");
});

test("an app with the newer protocol is listed with its name, too", async ({ app }) => {
  await app.open();
  await app.dump("Plant a tree.");
  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  const newer = new OtherApp({ pin: "2026-07-28" });
  await newer.connect(await serverOf(app));
  await expect
    .poll(async () => (await newer.call("find_ideas", { text: "tree" })).text)
    .toContain("Plant a tree");
  await expect(app.page.getByText(/^Last by Test App\. Today, /)).toBeVisible();
  await newer.client.close();
});

test("what is from a file is not passed off as the user's own words", async ({ app, other }) => {
  await app.open();
  await app.dump("Harbour walks are fun.");
  await app.page.locator("input[type=file]").setInputFiles(["tests/files/harbour.pdf"]);
  await expect(app.node("harbour.pdf")).toBeVisible();
  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  await other.connect(await serverOf(app));
  await expect.poll(async () => (await other.call("list_spaces")).failed).toBe(false);
  const { nodes } = await app.graph();
  const read = async (title: string) => {
    const { id } = nodes.find((node) => node.title === title)!;
    return (await other.call("read_ideas", { ids: [id] })).text;
  };
  expect(await read("Harbour walks are fun")).toContain("What the user said, word for word:");
  const others = nodes.filter(({ title }) => title !== "Harbour walks are fun");
  expect(others.length).toBeGreaterThan(1);
  for (const { title } of others) {
    const text = await read(title);
    expect(text).not.toContain("What the user said");
    if (title !== "harbour.pdf") expect(text).toContain("from a file or web page");
  }
});

test("a large space is listed in parts, by topic and by kind", async ({ app, other }) => {
  seed(app.dataFolder, 250);
  await app.open();
  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  await other.connect(await serverOf(app));
  await expect.poll(async () => (await other.call("list_spaces")).text).toContain("250 ideas");

  const ids = new Set<string>();
  for (let skip = 0; skip < 250; skip += 100) {
    const { text } = await other.call("list_ideas", { space: "Overall", skip });
    for (const [, id] of text.matchAll(/ \[([^\]]+)\]$/gm)) ids.add(id!);
    expect(text.includes("More with skip")).toBe(skip < 200);
  }
  expect(ids.size).toBe(250);

  const [, topic] = (await other.call("list_spaces")).text.match(/^- Topic: (.*) \(\d+\)$/m)!;
  const one = await other.call("list_ideas", { space: "Overall", topic });
  expect(one.text.match(/^## /gm)).toHaveLength(1);
  const todos = await other.call("list_ideas", { space: "Overall", kind: "todo" });
  const lines = todos.text.split("\n").filter((line) => line.startsWith("- "));
  expect(lines.length).toBeGreaterThan(20);
  expect(lines.every((line) => line.includes("(todo"))).toBe(true);
});

test("the Claude app gets an extension that works", async ({ app, other }) => {
  await app.open();
  await app.dump("Plant a tree.");
  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  await app.electron.evaluate(({ shell }) => {
    shell.openPath = (path) => {
      (globalThis as { opened?: string }).opened = path;
      return Promise.resolve("");
    };
  });
  await app.page.getByRole("button", { name: "Add to Claude" }).click();
  const file = join(app.dataFolder, "extension/Brain Dump.mcpb");
  // The file is there a moment earlier, and what comes below must not reach this first click.
  await expect
    .poll(() => app.electron.evaluate(() => (globalThis as { opened?: string }).opened))
    .toBe(file);

  const folder = join(app.dataFolder, "installed");
  execFileSync("unzip", ["-q", file, "-d", folder]);
  const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8")) as {
    server: { mcp_config: Server };
  };
  const { command, args } = manifest.server.mcp_config;
  await other.connect({ command, args: args.map((arg) => arg.replace("${__dirname}", folder)) });
  await expect
    .poll(async () => (await other.call("find_ideas", { text: "tree" })).text)
    .toContain("Plant a tree");

  // Without the Claude app, nothing would open it.
  await app.electron.evaluate(({ shell }) => {
    shell.openPath = () => Promise.resolve("No application");
  });
  await app.page.getByRole("button", { name: "Add to Claude" }).click();
  await expect(app.page.getByText(/The Claude app did not open/)).toBeVisible();
});

test("the command for Claude Code can be copied", async ({ app }) => {
  await app.open();
  await app.page.keyboard.press("Meta+,");
  await allow(app, "Overall");
  await app.page.evaluate(() => {
    navigator.clipboard.writeText = (text) => {
      document.title = text;
      return Promise.resolve();
    };
  });
  await app.page.getByRole("button", { name: "Copy command" }).click();
  await expect(app.page).toHaveTitle(
    /^claude mcp add --scope user --env ELECTRON_RUN_AS_NODE=1 -- brain-dump '/,
  );
});
