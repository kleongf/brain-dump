import { type App, expect, test } from "./app";

const nameField = { name: "Name of the space" };

/** The one that is offered after a move, and not the one that every dump has. */
const undoMove = (app: App) =>
  app.page
    .getByRole("listitem")
    .filter({ hasText: /^Moved \d+ ideas? to/ })
    .getByRole("button", { name: "Undo" })
    .click();

test("a new space is named right away, and can be renamed", async ({ app }) => {
  await app.open();
  await app.page.keyboard.press("Meta+n");
  const field = app.page.getByRole("textbox", nameField);
  await expect(field).toBeFocused();
  await app.page.keyboard.type("Garden");
  await app.page.keyboard.press("Enter");
  await expect(app.space("Garden")).toHaveAttribute("aria-current", "page");
  await expect(app.page.getByRole("heading", { name: "Garden" })).toBeVisible();
  // Straight on to the first dump.
  await expect(app.textBox).toBeFocused();

  await app.space("Garden").dblclick();
  await field.fill("Balcony");
  await field.press("Escape");
  await expect(app.space("Garden")).toBeVisible();

  // With the keyboard alone.
  await app.page.getByRole("button", { name: "Change Garden" }).focus();
  await app.page.keyboard.press("Enter");
  await app.page.getByRole("menuitem", { name: "Rename" }).press("Enter");
  await expect(field).toBeFocused();
  await app.page.keyboard.type("Balcony");
  await app.page.keyboard.press("Enter");
  await expect(app.space("Balcony")).toBeVisible();
  await expect(app.space("Garden")).toHaveCount(0);

  // A name cannot be empty.
  await app.space("Balcony").dblclick();
  await field.fill(" ");
  await field.press("Enter");
  await expect(app.space("Balcony")).toBeVisible();
});

test("deleting a space asks first, and keeps what is in it", async ({ app }) => {
  await app.open();
  await app.newSpace("Garden");
  await app.dump("Grow tomatoes on the balcony. Cook tomato soup.");
  await app.space("Garden").click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = app.page.getByRole("alertdialog");
  await expect(dialog).toContainText("They move to Overall.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(app.nodes).toHaveCount(2);

  await app.space("Garden").click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(app.space("Garden")).toHaveCount(0);
  await expect(app.space("Overall")).toHaveAttribute("aria-current", "page");
  await expect(app.nodes).toHaveCount(2);
  await expect(app.entries).toHaveCount(1);
  expect(await app.links()).toHaveLength(1);

  // The same from outside of it.
  await app.newSpace("Kitchen");
  await app.dump("Sharpen the knives.");
  await app.space("Overall").click();
  await expect(app.nodes).toHaveCount(2);
  await app.space("Kitchen").click({ button: "right" });
  await app.page.getByRole("menuitem", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(app.nodes).toHaveCount(3);
  await expect(app.entries).toHaveCount(2);
});

test("ideas move to another space together, and back again", async ({ app }) => {
  await app.open();
  await app.newSpace("Garden");
  const { id: garden } = (await app.page.evaluate(() => window.brain.listSpaces()))[0]!;
  await app.space("Overall").click();
  await app.dump("Grow tomatoes on the balcony. Cook tomato soup. Freeze the soup in jars.");
  const before = await app.links();
  expect(before).toHaveLength(2);

  const list = await app.openList();
  await list.getByRole("button", { name: /^Grow tomatoes/ }).click({ modifiers: ["Meta"] });
  await list.getByRole("button", { name: /^Cook tomato soup/ }).click();
  const bar = app.page.getByRole("toolbar", { name: "Selected ideas" });
  await expect(bar.getByRole("status")).toHaveText("2 selected");
  await bar.getByRole("button", { name: "Move to…" }).click();
  await app.page.getByRole("menuitem", { name: "Garden" }).click();
  await expect(app.page.getByText("Moved 2 ideas to Garden")).toBeVisible();
  await expect(app.page.getByText("1 link to ideas that stayed behind is gone.")).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText("0 selected");
  expect(await app.links()).toEqual([]);
  expect(await app.links(garden)).toHaveLength(1);

  await undoMove(app);
  await expect(list.getByRole("button", { name: /^Grow tomatoes/ })).toBeVisible();
  expect(await app.links()).toEqual(before);
  expect((await app.graph(garden)).nodes).toEqual([]);
});

test("an idea that moves is linked in its new space, and not after an undo", async ({ app }) => {
  await app.open();
  await app.dump("Learn to bake sourdough bread.");
  await app.newSpace("Kitchen");
  await app.dump("Sharpen the bread knife. Buy a red apron.");
  const { id: kitchen } = (await app.page.evaluate(() => window.brain.listSpaces()))[0]!;
  expect(await app.links()).toEqual([]);

  await app.space("Overall").click();
  const list = await app.openList();
  await list.getByRole("button", { name: /^Learn to bake/ }).click({ modifiers: ["Meta"] });
  await app.page.getByRole("button", { name: "Move to…" }).click();
  await app.page.getByRole("menuitem", { name: "Kitchen" }).click();
  await expect
    .poll(() => app.links(kitchen))
    .toEqual(["Learn to bake sourdough bread - Sharpen the bread knife"]);

  await undoMove(app);
  await expect(list.getByRole("button", { name: /^Learn to bake/ })).toBeVisible();
  expect(await app.links(kitchen)).toEqual([]);
});

test("an idea can be dragged onto a space, or start a new one", async ({ app }) => {
  await app.open();
  await app.newSpace("Garden");
  await app.space("Overall").click();
  await app.dump("Grow tomatoes on the balcony. Paint the kitchen blue.");
  const list = await app.openList();
  await list.getByRole("listitem").filter({ hasText: "Grow tomatoes" }).dragTo(app.space("Garden"));
  await expect(app.page.getByText("Moved 1 idea to Garden")).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveText([/Paint the kitchen/]);

  await app.page.getByRole("button", { name: "Select" }).click();
  await app.page.getByRole("button", { name: "Select all" }).click();
  await app.page.getByRole("button", { name: "Move to…" }).click();
  await app.page.getByRole("menuitem", { name: "New space" }).click();
  await expect(app.page.getByRole("textbox", nameField)).toBeFocused();
  await app.page.keyboard.type("Kitchen");
  await app.page.keyboard.press("Enter");
  await expect(app.space("Kitchen")).toHaveAttribute("aria-current", "page");
  await expect(list.getByRole("listitem")).toHaveText([/Paint the kitchen/]);
});
