import type { App } from "./app";
import { expect, test } from "./app";
import { later } from "./later";
import { Website } from "./website";

const page = (app: App) => app.page.getByRole("region", { name: "Since you were last here" });
const part = (app: App, name: string) => page(app).getByRole("region", { name });
const row = (app: App) =>
  app.page.getByRole("navigation").getByRole("button", { name: "Since last time" });

/** Close the app, and open it again after some time. */
async function away(app: App, time: { days?: number; hours?: number }): Promise<void> {
  await app.close();
  later(app.dataFolder, time);
  await app.open();
}

/** The window of a test is never in front, so it has to be told. */
const focus = (app: App, event: "focus" | "blur") =>
  app.electron.evaluate(
    ({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0]!.emit(name),
    event,
  );

test("an old idea that fits the last dumps comes back, and says why", async ({ app }) => {
  await app.open();
  await app.dump("Collect rain water in a barrel. Also a second barrel. Paint the fence.");
  await away(app, { days: 10 });
  // There is nothing new, so nothing is in the way.
  await expect(app.nodes).toHaveCount(2);
  await expect(page(app)).toBeHidden();
  await expect(row(app)).toBeHidden();
  await app.dump("A barrel could be a table. Also a small barrel.");
  expect(await app.links()).toEqual(["A barrel could be a table - Collect rain water in a barrel"]);

  await away(app, { days: 1 });
  await expect(page(app)).toContainText("That was yesterday at");
  const old = part(app, "Worth another look");
  await expect(old.getByRole("listitem")).toHaveCount(1);
  await expect(old).toContainText("a second barrel");
  await expect(old).toContainText("Fits “A barrel could be a table” from yesterday, both about");
  await expect(page(app)).not.toContainText("Paint the fence");

  // It leads to the idea, with both of them lit up.
  await old.getByRole("button", { name: "Collect rain water in a barrel" }).click();
  await expect(page(app)).toBeHidden();
  await expect(app.panel).toContainText("a second barrel");
  await expect(app.page.locator("[data-lit=true]").first()).toBeAttached();
  await expect(app.node("Collect rain water in a barrel")).toHaveAttribute("data-lit", "true");
  await expect(app.node("A barrel could be a table")).toHaveAttribute("data-lit", "true");
  await expect(app.node("Paint the fence")).not.toHaveAttribute("data-lit", "true");

  // The page can be opened again, but does not come by itself a second time.
  await row(app).click();
  await expect(page(app)).toBeVisible();
  await page(app).getByRole("button", { name: "Close" }).click();
  await expect(app.nodes).toHaveCount(3);
  await away(app, { hours: 1 });
  await expect(row(app)).toBeVisible();
  await expect(page(app)).toBeHidden();
  // The next day, it is not the same idea again.
  await away(app, { days: 1 });
  await expect(app.nodes).toHaveCount(3);
  await expect(page(app)).toBeHidden();
  await expect(row(app)).toBeHidden();
});

test("it opens in a window that stayed open, and a dump goes back to the graph", async ({
  app,
}) => {
  await app.open();
  await app.dump("Collect rain water in a barrel. Also a second barrel.");
  await focus(app, "blur");
  later(app.dataFolder, { days: 10 });
  await focus(app, "focus");
  await app.dump("A barrel could be a table. Also a small barrel.");
  await focus(app, "blur");
  later(app.dataFolder, { hours: 5 });
  await focus(app, "focus");
  await expect(part(app, "Worth another look")).toContainText("Collect rain water in a barrel");
  // The text box is beside it all the time.
  await app.dump("Paint the fence.");
  await expect(page(app)).toBeHidden();
  await expect(app.node("Paint the fence")).toBeAttached();
});

test("it stays closed if the user wants that", async ({ app }) => {
  await app.open();
  await app.page.keyboard.press("Meta+,");
  await app.page.getByRole("switch", { name: "Show what is new when I come back" }).click();
  await app.page.getByRole("button", { name: "Done" }).click();
  await app.dump("Collect rain water in a barrel. Also a second barrel.");
  await away(app, { days: 10 });
  await app.dump("A barrel could be a table. Also a small barrel.");
  await away(app, { days: 1 });
  await expect(row(app)).toBeVisible();
  await expect(page(app)).toBeHidden();
  await row(app).click();
  await expect(page(app)).toContainText("Collect rain water in a barrel");
});

test("what was found, made, and is waiting for an OK is on it", async ({ app }) => {
  const website = new Website();
  const env = { BRAIN_WEBSITE: await website.open() };
  await app.open(env);
  await app.newSpace("Garden");
  await app.dump("Grow tomatoes on the balcony. Edit in hours and clean up.");
  await focus(app, "blur");
  later(app.dataFolder, { hours: 5 });
  // Meanwhile, the app goes on.
  const ids = Object.fromEntries(
    await app.page.evaluate(async () => {
      const [space] = await window.brain.listSpaces();
      const { nodes } = await window.brain.getGraph(space!.id);
      return nodes.map(({ id, title }) => [title, id]);
    }),
  ) as Record<string, string>;
  const start = (what: "lookInto" | "makeFor", title: string) =>
    app.page.evaluate(
      ([name, id]) =>
        name === "lookInto" ? window.brain.lookInto(id!) : window.brain.makeFor(id!, ""),
      [what, ids[title]!],
    );
  await start("lookInto", "Grow tomatoes on the balcony");
  await expect(app.page.getByText("Found something for 1 idea")).toBeVisible();
  await start("makeFor", "Edit in hours and clean up");
  await expect(app.page.getByRole("status").getByText(/OK|asks|waiting/i)).toBeVisible();
  await focus(app, "focus");

  await expect(part(app, "Waiting for your OK")).toContainText("Edit in hours and clean up");
  const found = part(app, "Found on the web");
  await expect(found).toContainText("Tomatoes need at least six hours of sun.");
  await expect(found).toContainText("Garden");
  await expect(found.getByRole("link").first()).toHaveAttribute("href", /^http/);

  // It follows along while it is open.
  await part(app, "Waiting for your OK").getByRole("button").click();
  await expect(app.panel.getByText("It deletes files.")).toBeVisible();
  await row(app).click();
  await expect(part(app, "Made for you")).toBeHidden();
  await app.page.evaluate(async () => {
    const [space] = await window.brain.listSpaces();
    const { jobs } = await window.brain.getMaking(space!.id);
    await window.brain.answerJob(jobs[0]!.id, true);
  });
  await expect(part(app, "Made for you")).toContainText("Hours it takes");
  await expect(part(app, "Made for you")).toContainText("For “Edit in hours and clean up”");
  await expect(part(app, "Waiting for your OK")).toBeHidden();
  website.close();
});
