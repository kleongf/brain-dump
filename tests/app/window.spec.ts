import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./app";
import { later } from "./later";
import { fill } from "./old";
import { Website } from "./website";

async function problems(page: Page): Promise<string[]> {
  // Text that is fading in has too little contrast for a moment.
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page })
    .setLegacyMode()
    // A best practice, not a WCAG rule: open dialogs sit outside the page's
    // landmarks, and move the focus into themselves.
    .disableRules(["region"])
    .analyze();
  return violations.flatMap(({ id, nodes }) =>
    nodes.map((node) => `${id}: ${node.html}\n${node.failureSummary}`),
  );
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the ${colorScheme} theme is readable and labelled`, async ({ app }, info) => {
    await app.open();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (name: string) => {
      expect.soft(await problems(app.page), name).toEqual([]);
      await app.page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    await check("welcome");
    await app.dump(
      "Grow tomatoes on the balcony. I need to buy a balcony chair on Monday. Do tomatoes like coffee? Cook tomato soup.",
    );
    await app.ask("What about tomatoes?");
    await app.node("Cook tomato soup").click();
    await check("graph");
    await app.page.getByRole("radio", { name: "List" }).click();
    await check("list");
    await app.page.getByRole("button", { name: "Close" }).click();
    await app.page.getByRole("button", { name: /^Cook tomato soup/ }).click({
      modifiers: ["Meta"],
    });
    await check("list-selecting");
    await app.page.getByRole("button", { name: "Move to…" }).click();
    await check("move-menu");
    await app.page.keyboard.press("Escape");
    await app.page.getByRole("button", { name: "Done", exact: true }).click();
    await app.page.getByRole("button", { name: /^Due date of/ }).click();
    await app.page.getByRole("menuitem", { name: "Today" }).click();
    await expect(app.space("Overall").getByRole("img")).toBeVisible();
    await app.page.getByRole("button", { name: "New space" }).click();
    await check("naming-a-space");
    await app.page.keyboard.press("Enter");
    await app.space("New space").click({ button: "right" });
    await check("space-menu");
    await app.page.getByRole("menuitem", { name: "Delete" }).click();
    await check("deleting-a-space");
    await app.page.getByRole("button", { name: "Cancel" }).click();
    await app.space("Overall").click();
    await app.page.getByRole("button", { name: "Export" }).click();
    await expect(app.page.getByLabel("Preview")).toContainText("Cook tomato soup");
    await check("export");
    await app.page.keyboard.press("Escape");
    await app.page.keyboard.press("Meta+k");
    await app.page.getByRole("searchbox", { name: "Find ideas" }).fill("tomato");
    await expect(app.page.getByRole("list", { name: "Found ideas" })).toContainText("soup");
    await check("search");
    await app.page.keyboard.press("Escape");
    await app.page.keyboard.press("Meta+,");
    await expect(app.page.getByRole("heading", { name: "Shortcuts" })).toBeVisible();
    await check("settings");
  });

  test(`what was looked up is readable in the ${colorScheme} theme`, async ({ app }, info) => {
    const website = new Website();
    await app.open({ BRAIN_WEBSITE: await website.open(), BRAIN_BY_ITSELF: "1" });
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (name: string) => {
      expect.soft(await problems(app.page), name).toEqual([]);
      await app.page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    await app.dump("Grow tomatoes in small pots. Call my brother.");
    await expect(app.page.getByText("Found something for 1 idea")).toBeVisible();
    await app.node("Grow tomatoes in small pots").click();
    await expect(app.panel.getByRole("list", { name: "Found on the web" })).toBeVisible();
    await check("found");
    await app.page.getByRole("button", { name: "Show what was looked up" }).click();
    await check("looked-up");
    await app.page.keyboard.press("Escape");
    website.refusing = true;
    await app.panel.getByRole("button", { name: "Look again" }).click();
    await expect(app.panel.getByText(/Later/)).toBeVisible();
    await check("waiting");
    await app.page.keyboard.press("Meta+,");
    await app.page.getByRole("radio", { name: "Tavily" }).click();
    await app.page.getByLabel("Tavily key").scrollIntoViewIfNeeded();
    await check("search-setting");
    website.close();
  });

  test(`what other apps have read is readable in the ${colorScheme} theme`, async ({
    app,
  }, info) => {
    const ideas = [{ id: "1", title: "Grow tomatoes on the balcony" }];
    const reads = [
      { id: "b", app: "Claude", at: Date.now(), asked: "Ideas about “tomatoes”", ideas },
      { id: "a", app: "Claude", at: 1, asked: "Which spaces and topics there are", ideas: [] },
    ];
    await writeFile(join(app.dataFolder, "app-reads.json"), JSON.stringify(reads));
    await app.open();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await app.newSpace("Kitchen");
    await app.page.keyboard.press("Meta+,");
    const part = app.page.getByRole("region", { name: "Other AI apps" });
    await part.getByRole("switch", { name: "Other AI apps may read Kitchen" }).click();
    await part.getByText("What they have read").scrollIntoViewIfNeeded();
    expect.soft(await problems(app.page)).toEqual([]);
    await app.page.screenshot({ path: info.outputPath("other-apps.png") });
    await part.getByRole("button", { name: "Show", exact: true }).click();
    await app.page.getByText("Got 1 idea").click();
    expect.soft(await problems(app.page)).toEqual([]);
    await app.page.screenshot({ path: info.outputPath("app-reads.png") });
  });

  test(`what was made is readable in the ${colorScheme} theme`, async ({ app }, info) => {
    await app.open();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (name: string) => {
      expect.soft(await problems(app.page), name).toEqual([]);
      await app.page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    await app.byItself("Ask");
    await app.dump("Edit in hours and clean up. Paint the fence.");
    await app.page.getByRole("button", { name: /^By itself/ }).click();
    await expect(app.page.getByRole("switch", { name: "Make things" })).toBeVisible();
    await check("by-itself");
    await app.page.keyboard.press("Escape");
    await app.node("Edit in hours and clean up").click();
    await app.panel.getByRole("button", { name: "Make something for this" }).click();
    await check("wish");
    await app.panel.getByRole("button", { name: "Start" }).click();
    await expect(app.panel.getByText("python3 job.py")).toBeVisible();
    await check("asking");
    await app.panel.getByRole("button", { name: "Run it" }).click();
    await expect(app.panel.getByText("It deletes files.")).toBeVisible();
    await check("asking-to-delete");
    await app.panel.getByRole("button", { name: "Run it" }).click();
    await app.node("Hours it takes").click();
    await app.panel.getByText("job.py", { exact: true }).click();
    await check("made");
    await app.page.getByRole("button", { name: "Show what was made" }).click();
    await check("jobs");
  });

  test(`changes in files are readable in the ${colorScheme} theme`, async ({ app }, info) => {
    const folder = join(app.dataFolder, "home/Projects/cake recipes");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "shopping.txt"), "Buy milk.");
    await app.open();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await app.dump("Cake recipes project hours.");
    await app.node("Cake recipes project hours").click();
    await app.panel.getByRole("button", { name: "Make something for this" }).click();
    await app.panel.getByRole("button", { name: "Start" }).click();
    await expect(app.panel.getByText("May the app change your files?")).toBeVisible();
    expect.soft(await problems(app.page)).toEqual([]);
    await app.page.screenshot({ path: info.outputPath("changes.png") });
  });

  test(`the page about what is new is readable in the ${colorScheme} theme`, async ({
    app,
  }, info) => {
    const website = new Website();
    const env = { BRAIN_WEBSITE: await website.open() };
    await app.open(env);
    await app.dump(
      "Collect rain water in a barrel. Also the drain pipe is close. Why is bread flat? Also the bread is sour.",
    );
    await app.newSpace("Balcony");
    await app.dump("Cook tomato soup. Also roast them with garlic first.");
    await app.close();
    later(app.dataFolder, { days: 12 });
    await app.open(env);
    await app.dump(
      "Grow tomato plants in pots. Also a tomato that is small. Edit in hours and clean up. Paint hours of work.",
    );
    await app.space("Overall").click();
    await app.dump(
      "A barrel could be a table. Also a small one. Bread for the neighbours. Also bread for us.",
    );
    await app.space("Balcony").click();
    await app.electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.emit("blur"),
    );
    later(app.dataFolder, { hours: 15 });
    await app.node("Grow tomato plants in pots").click();
    await app.panel.getByRole("button", { name: "Look into this" }).click();
    await expect(app.page.getByText("Found something for 1 idea")).toBeVisible();
    for (const title of ["Paint hours of work", "Edit in hours and clean up"]) {
      await app.node(title).click();
      await app.panel.getByRole("button", { name: "Make something for this" }).click();
      await app.panel.getByRole("button", { name: "Start" }).click();
      await expect(app.panel.getByRole("button", { name: "Start" })).toBeHidden();
    }
    await expect(app.panel.getByText("It deletes files.")).toBeVisible();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await app.electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.emit("focus"),
    );
    const page = app.page.getByRole("region", { name: "Since you were last here" });
    await expect(page.getByRole("region")).toHaveCount(4);
    expect.soft(await problems(app.page)).toEqual([]);
    await app.page.screenshot({ path: info.outputPath("news.png") });
    await page.getByRole("region", { name: "Worth another look" }).scrollIntoViewIfNeeded();
    await app.page.screenshot({ path: info.outputPath("news-old.png") });
    website.close();
  });

  test(`a long history is readable in the ${colorScheme} theme`, async ({ app }, info) => {
    fill(app.dataFolder, 60);
    await app.open();
    await app.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const check = async (name: string) => {
      expect.soft(await problems(app.page), name).toEqual([]);
      await app.page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    await check("answer");
    await expect(app.microphone).toBeEnabled();
    await app.microphone.click();
    await expect(app.page.getByRole("button", { name: "Stop recording" })).toContainText("0:0");
    await check("recording");
    await app.page.keyboard.press("Escape");
    await app.entries.first().scrollIntoViewIfNeeded();
    await expect(app.page.getByRole("button", { name: "Newest" })).toBeVisible();
    await check("earlier");
  });
}

test("the window cannot reach the internet or the system", async ({ app }) => {
  await app.open();
  const result = await app.page.evaluate(async () => {
    const reached = await fetch("https://example.com/").then(
      () => true,
      () => false,
    );
    return { reached, node: "process" in window || "require" in window };
  });
  expect(result).toEqual({ reached: false, node: false });
  // The refusal is written to the console, which is what we wanted.
  app.problems.length = 0;
});

test("spoken words land in the text box", async ({ app }) => {
  await app.open();
  await expect(app.microphone).toBeEnabled();
  await app.microphone.click();
  await expect(app.page.getByRole("button", { name: "Stop recording" })).toContainText("0:01");
  await app.microphone.click();
  await expect(app.textBox).toHaveValue("words from the microphone");
  await app.page.keyboard.press("Enter");
  await expect(app.nodes).toHaveText(["words from the microphone"]);
});
