import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./app";
import { seed } from "./sample";

test("a graph is written down, copied, and saved", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  await app.page.getByRole("button", { name: "Export" }).click();
  const dialog = app.page.getByRole("dialog");
  const preview = dialog.getByLabel("Preview");
  await expect(preview).toContainText("36 ideas and");
  await expect(preview).toContainText(/## Topic: \w+/);
  await expect(dialog).toContainText(/About [\d,]+ tokens/);

  // Kept from the real clipboard, which belongs to whoever uses this Mac.
  await app.page.evaluate(() => {
    navigator.clipboard.writeText = (text) => {
      document.body.dataset.copied = text;
      return Promise.resolve();
    };
  });
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await app.page.evaluate(() => document.body.dataset.copied);
  expect(copied).toBe(await preview.textContent());

  await dialog.getByRole("switch", { name: "Include your original words" }).click();
  await expect(preview).toContainText("> Grow tomatoes on the balcony.");
  await expect(dialog.getByRole("button", { name: "Copy" })).toBeVisible();

  await dialog.getByRole("radio", { name: "JSON" }).click();
  await expect(preview).toContainText('"format": "brain-dump"');
  const file = join(app.dataFolder, "ideas.json");
  await app.electron.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
  }, file);
  await dialog.getByRole("button", { name: "Save…" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = JSON.parse(await readFile(file, "utf8")) as { ideas: unknown[]; topics: unknown[] };
  expect(saved.ideas).toHaveLength(36);
  expect(saved.topics.length).toBeGreaterThan(3);
});

test("of a long export, only the start is shown, but all of it is copied", async ({ app }) => {
  seed(app.dataFolder, 1000);
  await app.open();
  await app.page.evaluate(() => {
    navigator.clipboard.writeText = (text) => {
      document.body.dataset.copied = text;
      return Promise.resolve();
    };
  });
  await app.page.getByRole("button", { name: "Export" }).click();
  const dialog = app.page.getByRole("dialog");
  await expect(dialog.getByText(/^This is only the start/)).toBeVisible();
  const shown = (await dialog.getByLabel("Preview").textContent())!;
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await app.page.evaluate(() => document.body.dataset.copied!);
  expect(copied.length).toBeGreaterThan(shown.length);
  expect(copied.startsWith(shown.slice(0, -1))).toBe(true);
  expect(copied.match(/^### /gm)).toHaveLength(1000);
});

test("only the selected ideas are exported", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  const list = await app.openList();
  await app.page.getByRole("button", { name: "Select" }).click();
  await list.getByRole("button", { name: /^Tomato soup/ }).click();
  await list.getByRole("button", { name: /^Cook double/ }).click();
  await app.page.getByRole("button", { name: "Export…" }).click();
  const dialog = app.page.getByRole("dialog", { name: "Export 2 ideas" });
  await expect(dialog.getByLabel("Preview")).toContainText("2 ideas and");
  await app.page.keyboard.press("Escape");
  // The next export is about everything again.
  await app.page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(app.page.getByRole("dialog", { name: "Export these ideas" })).toBeVisible();
});
