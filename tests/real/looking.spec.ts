import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect, test } from "../app/app";

/** A file with nothing but a key for Tavily. Nothing here may print what is in it. */
const KEY_FILE = process.env.TAVILY_KEY_FILE;

test("ideas are looked up with the real models on the real web", async ({ app }, info) => {
  test.skip(!KEY_FILE || !existsSync(KEY_FILE), "Needs TAVILY_KEY_FILE");
  const key = readFileSync(KEY_FILE!, "utf8").trim();
  await app.open({
    BRAIN_SCRIPTS: resolve("python"),
    BRAIN_PYTHON: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
  });
  await expect(app.microphone).toBeEnabled();

  await app.page.keyboard.press("Meta+,");
  await app.page.getByRole("radio", { name: "Tavily" }).click();
  await app.page
    .getByLabel("Tavily key")
    .fill(key)
    .catch(() => {
      // Playwright's own error would tell the key.
      throw new Error("The key could not be typed.");
    });
  await app.page.getByRole("button", { name: "Save" }).click();
  await expect(app.page.getByText("Saved, and encrypted on this Mac.")).toBeVisible();
  await app.page.getByRole("button", { name: "Done", exact: true }).click();

  await app.page.getByRole("switch", { name: "Look things up" }).click();
  await app.dump(
    "I want to build a bat house for the garden, out of old pallets. At what temperature does beeswax melt? I have to call Nora back about Sunday.",
  );
  const looking = () => app.page.evaluate(() => window.brain.getLooking(null));
  const waitForAll = () =>
    expect
      .poll(
        async () => {
          const { looks, problem } = await looking();
          if (problem) throw new Error(problem);
          return looks.length > 0 && looks.every(({ status }) => status === "done");
        },
        { timeout: 5 * 60_000 },
      )
      .toBe(true);
  await waitForAll();
  // A dump and a question while an idea is looked into, which both go first.
  const bats = (await app.graph()).nodes.find(({ title }) => /bat/i.test(title))!;
  await app.node(bats.title).click();
  await app.panel.getByRole("button", { name: /^Look (into this|again)$/ }).click();
  await app.dump("Bats eat mosquitoes, so the bat house should hang near the pond.");
  await app.ask("What do I want to build for the bats?");
  await waitForAll();

  const { looks } = await looking();
  const { nodes } = await app.graph();
  for (const look of looks) {
    console.log(`\n${look.title}: ${look.status}, ${look.found} found`);
    for (const words of look.searches) console.log(`  searched: ${words}`);
    for (const { address } of look.pages) console.log(`  read: ${address}`);
  }
  for (const { title, findings } of nodes) {
    for (const { text, sentence, address } of findings) {
      console.log(`\n${title}\n  found: ${text}\n  “${sentence}” ${address}`);
    }
  }
  await app.page.screenshot({ path: info.outputPath("found.png") });
  await app.page.getByRole("button", { name: "Show what was looked up" }).click();
  await app.page.screenshot({ path: info.outputPath("looked-up.png") });

  expect(looks.filter(({ title }) => /nora/i.test(title))).toMatchObject([{ searches: [] }]);
  expect(nodes.some(({ findings }) => findings.length)).toBe(true);
  for (const file of await readdir(app.dataFolder, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const bytes = await readFile(join(file.parentPath, file.name)).catch(() => Buffer.alloc(0));
    // Not with expect(…).toContain, which would print it.
    expect(bytes.includes(key), file.name).toBe(false);
  }
});
