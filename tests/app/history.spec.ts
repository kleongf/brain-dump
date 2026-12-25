import { type App, expect, test } from "./app";
import { fill } from "./old";

const scroller = (app: App) => app.page.getByRole("list", { name: "History" }).locator("xpath=..");
const newest = (app: App) => app.page.getByRole("button", { name: "Newest" });
const old = (app: App, number: number) =>
  app.entries.filter({ hasText: new RegExp(`Old thought ${number}\\.`) });

test("an answer keeps its form, and its numbers lead to ideas", async ({ app }) => {
  fill(app.dataFolder, 0);
  await app.open();
  const answer = app.entries.last();
  await expect(answer.getByRole("strong")).toHaveText(["two plans", "Tomatoes"]);
  await expect(answer.getByRole("emphasis")).toHaveText("sun");
  await expect(answer.getByRole("listitem")).toHaveText([
    /^Tomatoes on the balcony 1$/,
    "small ones first",
    "six hours of sun",
    /^Soup from them 2$/,
    /^Look at rain too\s*$/,
    "2 * 3 * 4 = 24",
  ]);
  await expect(answer).toContainText("Is <b>this</b> half");
  await expect(answer).not.toContainText("**");
  await answer.getByRole("button", { name: /^2:/ }).first().click();
  await expect(app.panel).toBeVisible();
});

test("a long history opens at its end, and goes back in steps", async ({ app }) => {
  fill(app.dataFolder, 200);
  await app.open();
  await expect(app.entries.last()).toBeInViewport();
  await expect(app.entries).toHaveCount(30);
  await expect(newest(app)).toBeHidden();
  await expect(app.page.getByText("Today", { exact: true })).toHaveCount(1);
  await expect(app.page.getByText("Yesterday", { exact: true })).toHaveCount(1);

  // What is on screen stays where it is while older ones appear above it.
  await scroller(app).evaluate((box) => box.scrollTo(0, 60));
  const seen = old(app, 173);
  const before = (await seen.boundingBox())!.y;
  await scroller(app).evaluate((box) => box.scrollBy(0, -30));
  await expect(app.entries).toHaveCount(60);
  expect(Math.abs((await seen.boundingBox())!.y - before - 30)).toBeLessThan(3);

  // Without scrolling up to it, which would show earlier ones as well.
  await app.page
    .getByRole("button", { name: "Show earlier" })
    .evaluate((button: HTMLElement) => button.focus({ preventScroll: true }));
  await app.page.keyboard.press("Enter");
  await expect(app.entries).toHaveCount(90);

  await newest(app).click();
  await expect(app.entries.last()).toBeInViewport();
  await expect(newest(app)).toBeHidden();
});

test("reading old dumps is not interrupted until something new comes", async ({ app }) => {
  fill(app.dataFolder, 60);
  await app.open();
  await app.choose("Ask");
  await app.send("Tell me slowly about tomatoes");
  await expect(app.entries.last()).toContainText("word3");
  await expect(app.entries.last()).toBeInViewport();
  await scroller(app).hover();
  await app.page.mouse.wheel(0, -900);
  await expect(newest(app)).toBeVisible();
  const place = await scroller(app).evaluate((box) => box.scrollTop);
  await expect(app.entries.last()).toContainText("word30 ");
  expect(await scroller(app).evaluate((box) => box.scrollTop)).toBe(place);
  await app.entries.last().getByRole("button", { name: "Stop" }).click();

  await app.dump("Buy a kite.");
  await expect(app.entries.last()).toBeInViewport();
});

test("a long dump shows its start, and all of it when asked", async ({ app }) => {
  await app.open();
  const lines = Array.from({ length: 12 }, (_, index) => `Line number ${index + 1}.`);
  // Every line is compared with all others, which takes several seconds.
  await app.dump(lines.join("\n"), { timeout: 20_000 });
  const last = app.page.getByText("Line number 12.");
  const height = () => app.entries.last().evaluate((card) => card.clientHeight);
  const before = await height();
  await app.entries.last().getByRole("button", { name: "Show all of it" }).click();
  await expect.poll(height).toBeGreaterThan(before + 80);
  await expect(last.first()).toBeVisible();
  await app.entries.last().getByRole("button", { name: "Show less" }).click();
  await expect.poll(height).toBe(before);
  await app.dump("Buy a kite.");
  await expect(app.entries.last().getByRole("button", { name: /^Show/ })).toHaveCount(0);
});
