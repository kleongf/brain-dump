import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect, test } from "../app/app";

const BUILT = resolve("dist/mac-arm64/Brain Dump.app");
const PROGRAM = join(BUILT, "Contents/MacOS/Brain Dump");
const RESOURCES = join(BUILT, "Contents/Resources");

test("the finished app turns a dump and a file into ideas", async ({ app }) => {
  execFileSync("codesign", ["--verify", "--deep", "--strict", BUILT]);
  await app.open({}, PROGRAM);
  await app.dump("Plant tomatoes on the balcony. Buy pots for the tomatoes.");
  await expect(app.nodes).toHaveCount(2);
  expect(await app.links()).toHaveLength(1);
  // Read by a second program inside the app.
  await app.page.locator("input[type=file]").setInputFiles(["tests/files/harbour.pdf"]);
  await expect(app.node("harbour.pdf")).toBeVisible();

  await app.close();
  await app.open({}, PROGRAM);
  await expect(app.node("Plant tomatoes on the balcony")).toBeVisible();
  await expect(app.node("harbour.pdf")).toBeVisible();
});

test("another AI app reads ideas with what is inside the finished app", async ({ app }) => {
  await app.open({}, PROGRAM);
  await app.dump("Plant tomatoes on the balcony.");
  const { other } = await app.page.evaluate(async () => {
    await window.brain.changeSettings({ spacesForApps: [""] });
    return window.brain.getAppSetup();
  });
  const { command, args, env } = (
    JSON.parse(other) as {
      mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }>;
    }
  ).mcpServers["brain-dump"]!;
  // An update would take it for the app itself, and not notice that a new version is broken.
  expect(command).not.toContain(`${BUILT}/Contents/MacOS/`);
  const client = new Client({ name: "test-app", version: "1" });
  await client.connect(new StdioClientTransport({ command, args, env }));
  try {
    const found = await client.callTool({ name: "find_ideas", arguments: { text: "tomatoes" } });
    expect(JSON.stringify(found.content)).toContain("Plant tomatoes on the balcony");
  } finally {
    await client.close();
  }
});

test("the first launch installs Python and everything that the models need", async ({ app }) => {
  // The models themselves are pretend, because the real ones are 6 GB.
  const scripts = join(app.dataFolder, "scripts");
  cpSync("tests/fakes", scripts, { recursive: true });
  for (const file of ["pyproject.toml", "uv.lock"]) {
    cpSync(join(RESOURCES, "python", file), join(scripts, file));
  }
  await app.open({ BRAIN_SCRIPTS: scripts, BRAIN_PYTHON: "" }, PROGRAM);
  await expect(app.page.getByText("Getting what the models need")).toBeVisible();
  await expect(app.textBox).toBeVisible({ timeout: 9 * 60_000 });
  await app.dump("Plant a tree.");
  await expect(app.node("Plant a tree")).toBeVisible();

  // Programs that it makes run with that Python, and with nothing around them but their folder.
  await app.dump("Count the garden hours.");
  await app.node("Count the garden hours").click();
  await app.panel.getByRole("button", { name: "Make something for this" }).click();
  await app.panel.getByRole("button", { name: "Start" }).click();
  await expect(app.node("Hours it takes")).toBeVisible();

  // The app's own scripts find what they need in there, and in each other.
  execFileSync(
    join(app.dataFolder, "python/bin/python"),
    ["-B", "-c", "import chat_server, download_models, embedder, transcriber"],
    { cwd: join(RESOURCES, "python") },
  );
});
