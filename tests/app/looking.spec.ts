import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type App, test as base, expect } from "./app";
import { GOOD_KEY, Website } from "./website";

const test = base.extend<{ website: Website }>({
  // eslint-disable-next-line no-empty-pattern
  website: async ({}, provide) => {
    const website = new Website();
    await website.open();
    await provide(website);
    website.close();
  },
});

const open = (app: App, website: Website) => app.open({ BRAIN_WEBSITE: website.address });
const found = (app: App) => app.panel.getByRole("list", { name: "Found on the web" });
const looked = (app: App) => app.page.getByRole("dialog").getByRole("list", { name: "Looked up" });
const showLooks = (app: App) =>
  app.page.getByRole("button", { name: "Show what was looked up" }).click();
const look = (app: App) =>
  app.panel.getByRole("button", { name: /^Look (into this|again)$/ }).click();

test("an idea can be looked into, and what was found can be taken out", async ({
  app,
  website,
}) => {
  await open(app, website);
  await app.dump("Grow tomatoes on the balcony. Cook soup.");
  await app.node("Grow tomatoes on the balcony").click();
  await look(app);
  await expect(found(app).getByRole("listitem")).toHaveCount(2);
  expect(website.searches).toEqual([
    { service: "duckduckgo", words: "Grow tomatoes on the balcony", key: null },
  ]);
  await expect(found(app)).toContainText("Tomatoes grow best in soil that is a little acid.");
  await expect(found(app)).toContainText("Tomatoes need at least six hours of sun.");
  await expect(found(app)).not.toContainText("Buy");
  await expect(found(app).getByRole("link").first()).toHaveAttribute(
    "href",
    `${website.address}/soil`,
  );

  // It is no note of the person, and changes no links.
  const [node] = (await app.graph()).nodes.filter(({ findings }) => findings.length);
  expect(node).toMatchObject({ notes: [], edited: false });
  expect(await app.links()).toEqual([]);
  // A search finds the idea by it.
  const results = await app.page.evaluate(() => window.brain.search("acid", null));
  expect(results.map(({ node: { title } }) => title)).toContain("Grow tomatoes on the balcony");

  // What was taken out does not come back.
  await found(app).getByRole("button", { name: "Remove what was found" }).first().click();
  await expect(found(app).getByRole("listitem")).toHaveCount(1);
  await look(app);
  await expect.poll(() => website.searches.length).toBe(2);
  await expect(app.panel.getByText("Nothing useful found")).toBeVisible();
  await expect(found(app).getByRole("listitem")).toHaveCount(1);

  // The whole of it can be undone.
  await showLooks(app);
  await expect(looked(app)).toContainText("Searched for “Grow tomatoes on the balcony”");
  await expect(
    looked(app)
      .getByRole("link", { name: /Soil for tomatoes/ })
      .first(),
  ).toBeVisible();
  await looked(app).getByRole("button", { name: "Undo" }).click();
  await expect(looked(app)).toContainText("Undone");
  await app.page.getByRole("button", { name: "Done" }).click();
  await expect(found(app)).toHaveCount(0);
});

test("an idea that is looked into twice counts once", async ({ app, website }) => {
  await open(app, website);
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  await expect(found(app).getByRole("listitem")).toHaveCount(2);
  website.grown = true;
  await look(app);
  await expect(found(app).getByRole("listitem")).toHaveCount(3);
  await expect(app.page.getByRole("status").getByText("Found something for 1 idea")).toBeVisible();
});

test("new ideas are looked into without a press", async ({ app, website }) => {
  await open(app, website);
  await app.dump("Tomatoes from before.");
  await app.close();

  await app.open({ BRAIN_WEBSITE: website.address, BRAIN_BY_ITSELF: "1" });
  await app.dump("Red tomatoes like coffee. Call my brother about tomatoes.");
  await expect(app.page.getByRole("status").getByText("Found something for 1 idea")).toBeVisible();
  // Only what is new, and nothing private.
  const words = () => website.searches.map(({ words: searched }) => searched);
  expect(words()).toEqual(["Red tomatoes like coffee"]);
  await showLooks(app);
  await expect(looked(app).locator("> li")).toHaveCount(2);
  await expect(looked(app)).toContainText("Nothing to look up");
  await app.page.keyboard.press("Escape");

  // It is on in a new space as well, which says so.
  await app.newSpace("Kitchen");
  await expect(app.page.getByText(/Only a few search words go to DuckDuckGo/)).toBeVisible();
  await app.dump("Tomatoes in the kitchen.");
  await expect.poll(words).toEqual(["Red tomatoes like coffee", "Tomatoes in the kitchen"]);
  await expect(app.page.getByRole("status").getByText("Found something for 1 idea")).toBeVisible();

  // Turned off, it stays off, and only there.
  const isOn = async (on: boolean) => {
    await app.page.getByRole("button", { name: "By itself: on" }).click();
    await expect(app.page.getByRole("switch", { name: "Look things up" })).toBeChecked({
      checked: on,
    });
    await app.page.keyboard.press("Escape");
  };
  await app.byItself("Look things up");
  await isOn(false);
  await app.dump("Tomatoes in a pan.");
  await app.close();
  await app.open({ BRAIN_WEBSITE: website.address, BRAIN_BY_ITSELF: "1" });
  await app.space("Overall").click();
  await isOn(true);
  await app.space("Kitchen").click();
  await isOn(false);
  await app.dump("Tomatoes in an oven.");
  expect(words()).toHaveLength(2);
  await app.byItself("Look things up");
  await app.dump("Tomatoes in a pot.");
  await expect.poll(words).toHaveLength(3);
});

test("what is made waits for what is found, and may use it", async ({ app, website }) => {
  await app.open({ BRAIN_WEBSITE: website.address, BRAIN_BY_ITSELF: "1" });
  await app.dump("Count the hours of sun for tomatoes.");
  await expect(app.node("Hours it takes")).toBeVisible();
  const { looks } = await app.page.evaluate(() => window.brain.getLooking(null));
  expect(looks).toMatchObject([{ status: "done", found: 1 }]);
});

test("what is made does not wait for a search service that refuses", async ({ app, website }) => {
  website.refusing = true;
  await app.open({ BRAIN_WEBSITE: website.address, BRAIN_BY_ITSELF: "1" });
  await app.dump("Count the hours of sun for tomatoes.");
  await expect(app.node("Hours it takes")).toBeVisible();
});

test("ideas wait while the search service refuses, also until the next start", async ({
  app,
  website,
}) => {
  website.refusing = true;
  await open(app, website);
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  await expect(app.panel.getByText(/Later. DuckDuckGo is refusing/)).toBeVisible();
  await expect(app.page.getByText(/1 idea will be looked into later/)).toBeVisible();
  expect(website.searches).toHaveLength(1);
  await app.close();

  website.refusing = false;
  await open(app, website);
  await app.node("Tomatoes like sun").click();
  await expect(found(app).getByRole("listitem")).toHaveCount(2);
});

test("choosing another service goes on at once, and its key stays secret", async ({
  app,
  website,
}, info) => {
  website.refusing = true;
  await open(app, website);
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  await expect(app.panel.getByText(/DuckDuckGo is refusing/)).toBeVisible();

  await app.page.keyboard.press("Meta+,");
  await app.page.getByRole("radio", { name: "Tavily" }).click();
  await expect.poll(() => website.searches.at(-1)).toMatchObject({ service: "tavily", key: null });

  const field = app.page.getByLabel("Tavily key");
  await field.fill("tvly-wrong");
  await app.page.getByRole("button", { name: "Save" }).click();
  await expect(app.page.getByText("Tavily does not accept this key.")).toBeVisible();
  await field.fill(` ${GOOD_KEY}\n`);
  await app.page.getByRole("button", { name: "Save" }).click();
  await expect(app.page.getByText("Saved, and encrypted on this Mac.")).toBeVisible();
  // It was tried with words that say nothing about the person.
  expect(website.searches.at(-1)).toEqual({ service: "tavily", words: "weather", key: GOOD_KEY });
  await app.page.screenshot({ path: info.outputPath("key.png") });
  await app.page.getByRole("button", { name: "Done", exact: true }).click();
  await app.node("Tomatoes like sun").click();
  await expect(found(app).getByRole("listitem")).toHaveCount(2);
  await look(app);
  await expect
    .poll(() => website.searches.at(-1))
    .toEqual({ service: "tavily", words: "Tomatoes like sun", key: GOOD_KEY });

  // Neither the key nor what was searched for is written in the clear.
  for (const file of await readdir(app.dataFolder, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const bytes = await readFile(join(file.parentPath, file.name)).catch(() => Buffer.alloc(0));
    expect(bytes.includes(GOOD_KEY), file.name).toBe(false);
    if (file.name.endsWith(".log")) expect(bytes.includes("weather")).toBe(false);
  }
});

test("a dump does not wait for an idea that is looked into", async ({ app, website }) => {
  await app.open({ BRAIN_WEBSITE: website.address, FAKE_SECONDS_PER_WORD: "0.1" });
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  // The model is writing about the pages by now.
  await expect.poll(() => website.searches.length).toBe(1);
  await app.dump("Cook soup.");
  await expect(app.panel.getByText("Looking on the web…")).toBeVisible();
  // The step that was interrupted is asked again, and the model is slow here.
  await expect(found(app).getByRole("listitem")).toHaveCount(2, { timeout: 25_000 });
  expect(website.searches).toHaveLength(1);
});

test("looking can be stopped, and begun again", async ({ app, website }) => {
  website.stuck = true;
  await open(app, website);
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  await expect(app.panel.getByText("Looking on the web…")).toBeVisible();
  await app.panel.getByRole("button", { name: "Stop" }).click();
  await expect(app.panel.getByRole("button", { name: "Look again" })).toBeVisible();
  website.stuck = false;
  await look(app);
  await expect(found(app).getByRole("listitem")).toHaveCount(2);
});

test("an export says what is from the web", async ({ app, website }) => {
  await open(app, website);
  await app.dump("Tomatoes like sun.");
  await app.node("Tomatoes like sun").click();
  await look(app);
  await expect(found(app)).toBeVisible();
  const text = (format: "markdown" | "json") =>
    app.page.evaluate(
      async (chosen) =>
        (
          await window.brain.previewExport(null, {
            format: chosen,
            originals: false,
            nodeIds: null,
          })
        ).text,
      format,
    );
  expect(await text("markdown")).toContain(
    `- Found on the web: Tomatoes need at least six hours of sun. (Sun and tomatoes, ${website.address}/sun)`,
  );
  expect(await text("json")).toContain('"foundOnTheWeb"');
});
