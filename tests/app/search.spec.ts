import { expect, test } from "./app";
import { seed } from "./sample";

test("search works with the keyboard alone", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry. Learn a poetry poem by heart.");
  await app.newSpace("Writing");
  await app.dump("Write a poetry newsletter. Buy stamps for all the letters to my old friends.");

  await app.page.keyboard.press("Meta+k");
  const box = app.page.getByRole("searchbox", { name: "Find ideas" });
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  await expect(box).toBeFocused();
  await app.page.keyboard.type("poet");
  await expect(found).toHaveCount(3);
  // "poe" finds the same three in another order.
  await expect(app.page.getByLabel("Found ideas")).toHaveAttribute("aria-busy", "false");
  await app.page.keyboard.press("ArrowDown");
  await expect(found.nth(1)).toBeFocused();
  await app.page.keyboard.press("ArrowDown");
  await app.page.keyboard.press("ArrowDown");
  await expect(found.nth(2)).toBeFocused();
  await app.page.keyboard.press("ArrowUp");
  await app.page.keyboard.press("ArrowUp");
  await expect(found.first()).toBeFocused();
  await app.page.keyboard.press("ArrowUp");
  await expect(box).toBeFocused();

  // Typing goes on in the text, wherever the focus is.
  await app.page.keyboard.press("ArrowDown");
  await app.page.keyboard.type("ry news");
  await expect(box).toHaveValue("poetry news");
  await expect(found.first()).toContainText("Write a poetry newsletter");
  await app.page.keyboard.press("Enter");
  await expect(app.page.getByRole("dialog")).toHaveCount(0);
  await expect(app.panel).toHaveAccessibleName("Write a poetry newsletter");
});

test("results that come late leave the keyboard where it can go on", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry. Write some poetry. Buy stamps for letters.");
  await app.page.keyboard.press("Meta+k");
  const box = app.page.getByRole("searchbox", { name: "Find ideas" });
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  await app.page.keyboard.type("poetry");
  await expect(found).toHaveCount(2);
  await box.fill("stamps slowly");
  await app.page.keyboard.press("ArrowDown");
  await expect(found.nth(1)).toBeFocused();
  // The one that was chosen is gone.
  await expect(found).toHaveText([/Buy stamps/]);
  await expect(box).toBeFocused();
});

test("search can stay in one space, and says when it finds nothing", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry.");
  await app.newSpace("Writing");
  await app.dump("Buy stamps for all the letters to my old friends.");
  await app.page.keyboard.press("Meta+k");
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  await app.page.keyboard.type("poetry");
  await expect(found).toHaveText([/Read more poetry.*Overall/]);
  await app.page.getByRole("radio", { name: "Here", exact: true }).click();
  await expect(app.page.getByText("Nothing found in Writing.")).toBeVisible();

  // The note explains why an idea was found.
  await app.page.getByRole("searchbox", { name: "Find ideas" }).fill("friends");
  await expect(found).toHaveText([/Buy stamps.*old friends/]);
});

test("Enter that comes before the results waits for them", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry. Paint the kitchen blue.");
  await app.page.keyboard.press("Meta+k");
  await app.page.keyboard.insertText("kitchen");
  await app.page.keyboard.press("Enter");
  await expect(app.panel).toHaveAccessibleName("Paint the kitchen blue");
});

test("Enter counts when the results are there, but not on screen yet", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry. Paint the kitchen blue.");
  await app.page.keyboard.press("Meta+k");
  // Presses it in the moment between the two, which a slow Mac hits now and then.
  await app.page.getByRole("searchbox", { name: "Find ideas" }).evaluate((input) => {
    const original = Object.getOwnPropertyDescriptor(Promise.prototype, "then")!;
    const then = original.value as (...args: unknown[]) => Promise<unknown>;
    Promise.prototype.then = function (this: Promise<unknown>, done: unknown, failed: unknown) {
      const andEnter = (value: unknown) => {
        const result = (done as (value: unknown) => unknown)(value);
        if (Array.isArray(value) && value.length > 0) {
          Reflect.defineProperty(Promise.prototype, "then", original);
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
        return result;
      };
      return Reflect.apply(then, this, [typeof done === "function" ? andEnter : done, failed]);
    } as typeof Promise.prototype.then;
  });
  await app.page.keyboard.insertText("kitchen");
  await expect(app.panel).toHaveAccessibleName("Paint the kitchen blue");
});

test("among many ideas that are alike, the one with that name comes first", async ({ app }) => {
  seed(app.dataFolder, 1000);
  await app.open();
  await app.page.keyboard.press("Meta+k");
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  for (const title of [
    "Tomato soup from roasted tomatoes 2",
    "Swap seedlings with the neighbours 13",
  ]) {
    await app.page.getByRole("searchbox", { name: "Find ideas" }).fill(title.toLowerCase());
    await expect(found.first().getByText(title, { exact: true })).toBeVisible();
  }
});
