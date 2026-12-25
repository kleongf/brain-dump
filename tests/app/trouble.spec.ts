import { expect, test } from "./app";

test("an answer that makes no sense is tried again, then kept as one idea", async ({ app }) => {
  await app.open();
  await app.dump("Please garble once. Plant a tree.");
  await expect(app.nodes).toHaveText(["Please garble once", "Plant a tree"]);
  await app.dump("Now garble always. Nothing may get lost.");
  await expect(app.node("Now garble always.")).toBeVisible();
  const { nodes } = await app.graph();
  const passages = await app.page.evaluate((id) => window.brain.getPassages(id), nodes[2]!.id);
  expect(passages.map(({ text }) => text)).toEqual(["Now garble always. Nothing may get lost."]);
});

test("a dump waits for the model to load, and survives a restart", async ({ app }) => {
  await app.open({ FAKE_LOADING_SECONDS: "60" });
  await app.send("Plant a tree.");
  await expect(app.entries.last()).toContainText("Waiting for the model to load");
  await app.close();
  await app.open();
  await expect(app.nodes).toHaveText(["Plant a tree"]);
});

test("a dump can be stopped, and leaves nothing behind", async ({ app }) => {
  await app.open();
  await app.send("Do this slowly. Plant a tree. Water the tree. Climb the tree.");
  await expect(app.entries.last()).toContainText("Finding ideas…");
  await app.entries.last().getByRole("button", { name: "Stop" }).click();
  await expect(app.entries.last()).toHaveAttribute("data-entry", "stopped");
  await expect(app.nodes).toHaveCount(0);
  // The next one is not held up.
  await app.dump("Buy a kite.");
  await expect(app.nodes).toHaveText(["Buy a kite"]);
});

test("a model that crashes says so, and the dump can be tried again", async ({ app }) => {
  await app.open();
  await app.send("Please crash now.");
  await expect(app.entries.last().getByRole("alert")).toBeVisible();
  await expect(app.entries.last().getByRole("button", { name: "Try again" })).toBeVisible();
  await app.dump("Buy a kite.");
  await expect(app.nodes).toHaveText(["Buy a kite"]);
});

test("without the model for meaning, words still link ideas", async ({ app }) => {
  await app.open({ FAKE_MEANING_ERROR: "The model files are damaged." });
  await app.dump("Grow tomatoes on the balcony.");
  await app.dump("Cook tomatoes for the soup.");
  expect(await app.links()).toHaveLength(1);
  await app.close();
  // Their meaning is read later.
  await app.open();
  await app.ask("tomato plans?");
  await expect(app.entries.last()).toContainText("You wrote about");
});

test("the first launch shows the download, and a failure can be tried again", async ({ app }) => {
  await app.open({ FAKE_DOWNLOAD: "fails once" });
  await expect(app.page.getByRole("alert")).toHaveText("This disk has 1.2 GB of free space.");
  await app.page.getByRole("button", { name: "Try again" }).click();
  await expect(app.page.getByText("What’s on your mind?")).toBeVisible();
});
