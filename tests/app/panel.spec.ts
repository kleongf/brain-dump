import { expect, test } from "./app";
import { seed } from "./sample";

test("an idea can be changed in its panel, and the model leaves it alone then", async ({ app }) => {
  await app.open();
  await app.dump("Learn to bake sourdough bread. Also rye flour.");
  await app.node("Learn to bake sourdough bread").click();
  const { panel } = app;
  const notes = panel.getByRole("list", { name: "Notes" }).getByRole("listitem");
  await expect(panel.getByRole("list", { name: "In your words" })).toContainText(
    "Learn to bake sourdough bread",
  );

  await panel.getByRole("button", { name: "Learn to bake sourdough bread" }).click();
  const name = panel.getByRole("textbox", { name: "Name of the idea" });
  await name.fill("Bake sourdough bread");
  await name.press("Enter");
  await expect(panel).toHaveAccessibleName("Bake sourdough bread");
  await expect(app.node("Bake sourdough bread")).toBeVisible();

  await panel.getByRole("button", { name: "Add a note" }).click();
  const box = panel.getByRole("textbox", { name: "New note" });
  await box.fill("Feed the starter at night");
  await box.press("Enter");
  await expect(notes).toHaveText(["rye flour", "Feed the starter at night"]);
  // The next one can be typed right away.
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("");
  await box.fill("Ask Mara for hers");
  await box.press("Enter");
  await expect(notes).toHaveCount(3);
  await box.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "rye flour" }).click();
  await panel.getByRole("textbox", { name: "Note", exact: true }).fill("Rye or spelt flour");
  // Clicking somewhere else saves too.
  await panel.getByRole("heading", { name: "In your words" }).click();
  await expect(notes.first()).toHaveText("Rye or spelt flour");
  await notes.nth(1).hover();
  await notes.nth(1).getByRole("button", { name: "Remove note" }).click();
  await expect(notes).toHaveText(["Rye or spelt flour", "Ask Mara for hers"]);

  expect((await app.graph()).nodes[0]).toMatchObject({
    title: "Bake sourdough bread",
    edited: true,
  });
});

test("Escape gives up a change first, and then closes the panel", async ({ app }) => {
  await app.open();
  await app.dump("Paint the balcony railing.");
  await app.node("Paint the balcony railing").click();
  await app.panel.getByRole("button", { name: "Paint the balcony railing" }).click();
  const name = app.panel.getByRole("textbox", { name: "Name of the idea" });
  await name.fill("Something else");
  await name.press("Escape");
  await expect(app.panel).toHaveAccessibleName("Paint the balcony railing");
  await app.page.keyboard.press("Escape");
  await expect(app.panel).toHaveCount(0);
  await expect(app.node("Paint the balcony railing")).toBeFocused();
});

test("an idea can become a todo with a date, and be done", async ({ app }) => {
  await app.open();
  await app.dump("Paint the balcony railing.");
  await app.node("Paint the balcony railing").click();
  await app.panel.getByRole("radio", { name: "Todo" }).click();
  await app.panel.getByLabel("Due").fill("2027-05-01");
  await app.panel.getByRole("checkbox", { name: "Done" }).check();
  await expect
    .poll(async () => (await app.graph()).nodes[0])
    .toMatchObject({ kind: "todo", due: "2027-05-01", done: true });
  await app.panel.getByLabel("Due").fill("");
  await expect.poll(async () => (await app.graph()).nodes[0]!.due).toBe(null);
});

test("links can be added with a reason, and taken away", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  await app.node("Sharpen the kitchen knives").click();
  const links = app.panel.getByRole("list", { name: "Linked ideas" });
  const before = await links.getByRole("listitem").count();
  await app.panel.getByRole("button", { name: "Link to another idea" }).click();
  await app.panel.getByRole("searchbox", { name: "Idea to link to" }).fill("bench");
  await app.page.keyboard.press("Enter");
  await app.panel.getByRole("textbox", { name: "Why they belong together" }).fill("tools go in it");
  await app.page.keyboard.press("Enter");
  const link = links.getByRole("listitem").filter({ hasText: "A bench with storage inside" });
  await expect(link).toContainText("tools go in it");
  expect(await app.links()).toContain("A bench with storage inside - Sharpen the kitchen knives");

  await link.hover();
  await link.getByRole("button", { name: "Remove link to A bench with storage inside" }).click();
  await expect(links.getByRole("listitem")).toHaveCount(before);
});

test("an idea can be deleted, after a question", async ({ app }) => {
  await app.open();
  await app.dump("Paint the balcony railing. Water the balcony plants.");
  await app.node("Paint the balcony railing").click();
  await app.panel.getByRole("button", { name: "Delete idea" }).click();
  const dialog = app.page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(app.panel).toBeVisible();
  await app.panel.getByRole("button", { name: "Delete idea" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(app.nodes).toHaveText(["Water the balcony plants"]);
  await expect(app.panel).toHaveCount(0);
});

test("an idea can be moved to another space from its panel", async ({ app }) => {
  await app.open();
  await app.dump("Paint the balcony railing. Water the balcony plants.");
  await app.newSpace("Balcony");
  await app.space("Overall").click();
  await app.node("Paint the balcony railing").click();
  await app.panel.getByRole("button", { name: "Move to…" }).click();
  // Escape closes only the menu.
  await expect(app.page.getByRole("menu")).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByRole("menu")).toHaveCount(0);
  await expect(app.panel).toBeVisible();
  await app.panel.getByRole("button", { name: "Move to…" }).click();
  await app.page.getByRole("menuitem", { name: "Balcony" }).click();
  await expect(app.nodes).toHaveText(["Water the balcony plants"]);
  await app.space("Balcony").click();
  await expect(app.nodes).toHaveText(["Paint the balcony railing"]);
});

test("a todo is checked off at once, however long it takes to save", async ({ app }) => {
  await app.open();
  await app.dump("I need to call the dentist.");
  await app.node("I need to call the dentist").click();
  // It never answers. The promises are kept, because Electron reports an error for one that is
  // cleaned up from memory, and then the box is right to change back.
  await app.electron.evaluate(({ ipcMain }) => {
    const waiting: unknown[] = [];
    ipcMain.removeHandler("updateNode");
    ipcMain.handle("updateNode", () => new Promise((resolve) => waiting.push(resolve)));
  });
  await app.panel.getByRole("checkbox", { name: "Done" }).check();
  await expect(app.panel.getByRole("checkbox", { name: "Done" })).toBeChecked();
});
