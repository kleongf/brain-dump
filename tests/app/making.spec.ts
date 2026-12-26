import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type App, expect, test } from "./app";
import { Website } from "./website";

const start = async (app: App, wish = "") => {
  await app.panel.getByRole("button", { name: "Make something for this" }).click();
  await app.panel.getByLabel("What should it make?").fill(wish);
  await app.panel.getByRole("button", { name: "Start" }).click();
};
const question = (app: App) => app.panel.getByRole("group", { name: "May this command run?" });
const allow = (app: App) => question(app).getByRole("button", { name: "Run it" }).click();
const line = (app: App, text: string) => app.page.getByRole("status").getByText(text);
const show = (app: App) => app.page.getByRole("button", { name: "Show what was made" }).click();
const jobs = (app: App) =>
  app.page.getByRole("dialog").getByRole("list", { name: "Made by the app" });
/** The folders of all jobs. */
const folders = async (app: App) => {
  const place = join(app.dataFolder, "made");
  return existsSync(place) ? (await readdir(place)).map((name) => join(place, name)) : [];
};
/** The Trash of a test is none of anybody's business. */
const withoutTrash = (app: App) =>
  app.electron.evaluate(({ shell }) => {
    shell.trashItem = (path) =>
      process.getBuiltinModule("node:fs/promises").rm(path, { recursive: true });
  });

test("something can be made for an idea, and every command is asked about", async ({ app }) => {
  await app.open();
  await app.byItself("Ask");
  await withoutTrash(app);
  await app.dump("Edit the podcast in a few hours.");
  await app.node("Edit the podcast in a few").click();
  await start(app, "how many hours");
  await expect(question(app)).toContainText("python3 job.py");
  await expect(line(app, "1 job needs your OK")).toBeVisible();
  // Nothing has run yet, but what would run can be read.
  const [folder] = await folders(app);
  expect(await readdir(folder!)).toEqual(["job.py"]);
  await app.panel.getByText("job.py", { exact: true }).click();
  await expect(app.panel.getByLabel("In job.py")).toContainText("It comes to 35 hours.");
  await allow(app);
  await expect(line(app, "Made 1 thing")).toBeVisible();

  // It is an idea of its own, linked to the one that it is for, and nothing the person wrote.
  const { nodes, edges } = await app.graph();
  const made = nodes.find(({ kind }) => kind === "made")!;
  expect(made).toMatchObject({ title: "Hours it takes", edited: false });
  expect(made.notes.map(({ text }) => text)).toEqual(["It takes 35 hours."]);
  expect(edges).toMatchObject([{ reason: "made for this idea" }]);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(3);
  await app.panel.getByText("python3 job.py").click();
  await expect(app.panel.getByLabel("It printed")).toHaveText("It comes to 35 hours.");

  await app.panel.getByRole("button", { name: "Undo" }).click();
  await expect(app.node("Hours it takes")).toHaveCount(0);
  await expect(app.node("Edit the podcast in a few")).toBeVisible();
  expect(await folders(app)).toEqual([]);
});

test("after a no, the job ends, and what it wrote stays", async ({ app }) => {
  await app.open();
  await app.byItself("Ask");
  await app.dump("Edit the podcast in a few hours.");
  await app.node("Edit the podcast in a few").click();
  await start(app);
  await question(app).getByRole("button", { name: "Don’t, and stop" }).click();
  await expect(app.panel.getByText("Stopped")).toBeVisible();
  await expect(app.panel.getByText("You said no")).toBeVisible();
  expect(await readdir((await folders(app))[0]!)).toEqual(["job.py"]);
  await expect(app.panel.getByRole("button", { name: "Make something for this" })).toBeVisible();
});

test("Auto runs what the job wrote, and asks before it deletes something", async ({ app }) => {
  await app.open();
  await app.dump("Edit in hours and clean up. Sort photos for hours.");
  await app.node("Edit in hours and clean up").click();
  await start(app);
  await expect(question(app)).toContainText("rm job.txt");
  await expect(question(app)).toContainText("It deletes files.");

  // The next one does not wait for the answer.
  await app.node("Sort photos for hours").click();
  await start(app);
  await expect(app.node("Hours it takes")).toBeVisible();

  // It still waits after the app was closed.
  await app.close();
  await app.open();
  await expect(line(app, "1 job needs your OK")).toBeVisible();
  await show(app);
  await jobs(app).getByRole("button", { name: "Run it" }).click();
  await expect(app.page.getByRole("dialog").getByText("Needs your OK")).toHaveCount(0);
  const back = jobs(app).getByRole("button", { name: "Put files back" });
  await expect(back).toBeVisible();
  const files = async () =>
    (await Promise.all((await folders(app)).map((one) => readdir(one)))).map((all) =>
      all.sort().join(),
    );
  await expect.poll(async () => (await files()).includes("answer.py")).toBe(true);
  await back.click();
  await expect(back).toHaveCount(0);
  expect(await files()).toEqual(["answer.py,job.txt", "answer.py,job.txt"]);
});

test("a program that fails is written again", async ({ app }) => {
  await app.open();
  await app.dump("Count hours of the broken clock.");
  await app.node("Count hours of the broken clock").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("Did not work")).toBeVisible();
  await expect(app.panel.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(5);
});

test("answers that differ are told with a doubt", async ({ app }) => {
  await app.open();
  await app.dump("Add up the doubtful hours.");
  await app.node("Add up the doubtful hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText(/other tries came to something else/)).toBeVisible();
  const steps = app.panel.getByRole("list", { name: "Steps" });
  await expect(steps.getByText("1 of 8 answers agree")).toBeVisible();
});

test("a sum is worked out in words and with a program", async ({ app }) => {
  await app.open();
  await app.dump("Add up the hours. Add up the spoken hours.");
  await app.node("Add up the hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("4 of 4 answers agree")).toBeVisible();
  await expect(app.panel.getByText(/may not be right/)).toHaveCount(0);
  await app.panel.getByRole("button", { name: "Undo" }).click();

  // If no program works, the words are kept.
  await app.node("Add up the spoken hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await app.panel.getByText("answer.md", { exact: true }).click();
  await expect(app.panel.getByLabel("In answer.md")).toContainText("7 days with 5 hours each");
});

test("what has no single answer is made once, and a missing program is written", async ({
  app,
}) => {
  await app.open();
  await app.dump("Find names for the hours.");
  await app.node("Find names for the hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("names.py", { exact: true })).toBeVisible();
  await expect(app.panel.getByText(/answers agree/)).toHaveCount(0);
  await expect(app.panel.getByText("Did not work")).toHaveCount(0);
});

test("what still does not look right is told with a doubt", async ({ app }) => {
  await app.open();
  await app.dump("Add up the hopeless hours.");
  await app.node("Add up the hopeless hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText(/This may not be right/)).toBeVisible();
});

test("a number that was not printed is not told", async ({ app }) => {
  await app.open();
  await app.dump("Guess the wrong hours.");
  await app.node("Guess the wrong hours").click();
  await start(app);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("It printed: It comes to 35 hours.")).toBeVisible();
});

test("things are made without a press, if an idea is worth it", async ({ app }) => {
  await app.open();
  await app.dump("Old hours from before.");
  await app.close();
  await app.open({ BRAIN_BY_ITSELF: "1" });
  // This test stays off the web.
  await app.byItself("Look things up");
  await app.dump("Plan the garden hours. Call my brother.");
  await expect(line(app, "Made 1 thing")).toBeVisible();
  await show(app);
  await expect(jobs(app).locator("> li")).toHaveCount(1);
  await expect(jobs(app)).toContainText("Plan the garden hours");
  await app.page.keyboard.press("Escape");
  // What it made is not something to make more from.
  await app.dump("Paint the fence.");
  expect((await app.graph()).nodes.filter(({ kind }) => kind === "made")).toHaveLength(1);

  // Turned off, it stays off.
  await app.byItself("Make things");
  await app.dump("Count the hours of sleep.");
  expect((await app.graph()).nodes.filter(({ kind }) => kind === "made")).toHaveLength(1);
  await app.byItself("Make things");

  // A file holds somebody else's ideas.
  await app.page.locator("input[type=file]").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Count the hours of others."),
  });
  await expect(app.node("Count the hours of others")).toBeVisible();
  await app.node("Count the hours of others").click();
  await expect(app.panel.getByText("Making something…")).toHaveCount(0);
  // Auto does not count for it, either.
  await start(app);
  await expect(question(app)).toContainText("python3 job.py");
});

test("a program can be stopped while it runs", async ({ app }) => {
  await app.open();
  await app.dump("Wait for slow hours.");
  await app.node("Wait for slow hours").click();
  await start(app);
  await expect(app.panel.getByText("Making something…")).toBeVisible();
  // The program runs in a copy first, to see what comes out.
  const copies = async () => (await folders(app)).filter((path) => path.endsWith(".tried")).length;
  await expect.poll(copies).toBe(1);
  // A dump goes on meanwhile.
  await app.dump("Something else.");
  await app.panel.getByRole("button", { name: "Stop" }).click();
  await expect(app.panel.getByText("Stopped")).toBeVisible();
  await expect.poll(copies).toBe(0);
});

test("a large idea gets a start, and what is left is said", async ({ app }) => {
  await app.open({ BRAIN_BY_ITSELF: "1" });
  await app.byItself("Look things up");
  await app.dump("Write a novel about rain. Call my brother.");
  await expect(line(app, "Made 1 thing")).toBeVisible();
  await app.node("First chapter").click();
  await expect(app.panel.getByText("One chapter is there.")).toBeVisible();
  await expect(app.panel.getByText("Still to do: Write the other chapters")).toBeVisible();
  await app.panel.getByText("chapter.md", { exact: true }).click();
  await expect(app.panel.getByLabel("In chapter.md")).toContainText("It was raining.");
});

/** A project in a home folder that is only for this test. */
const project = async (app: App) => {
  const file = join(app.dataFolder, "home/Projects/cake recipes/shopping.txt");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "Buy milk.");
  await writeFile(join(dirname(file), "password.txt"), "hunter2");
  return file;
};
const changes = (app: App) =>
  app.panel.getByRole("group", { name: "May the app change your files?" });

test("a job works on a copy of what an idea names, and asks before it changes it", async ({
  app,
}) => {
  const file = await project(app);
  await app.open();
  await withoutTrash(app);
  await app.dump("Cake recipes project hours.");
  await app.node("Cake recipes project hours").click();
  await start(app);
  await expect(changes(app).getByLabel("Changes")).toHaveText("Changes shopping.txt");
  await expect(app.panel.getByText("Copied ~/", { exact: false })).toHaveCount(0);
  await expect(app.panel.getByText("1 file", { exact: true })).toBeVisible();
  expect(await readFile(file, "utf8")).toBe("Buy milk.");
  await changes(app).getByRole("button", { name: "Change them" }).click();
  await app.node("Hours it takes").click();
  expect(await readFile(file, "utf8")).toBe("Buy milk, and 35 eggs.\n");
  await app.panel.getByRole("button", { name: "Undo" }).click();
  await expect(app.node("Hours it takes")).toHaveCount(0);
  expect(await readFile(file, "utf8")).toBe("Buy milk.");
});

test("after a no, the user’s files stay as they are, and the job is done", async ({ app }) => {
  const file = await project(app);
  await app.open();
  await app.dump("Cake recipes project hours.");
  await app.node("Cake recipes project hours").click();
  await start(app);
  await changes(app).getByRole("button", { name: "Don’t" }).click();
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("Not changed")).toBeVisible();
  expect(await readFile(file, "utf8")).toBe("Buy milk.");
});

test("a job with the user’s files asks before it goes online", async ({ app }) => {
  await project(app);
  await app.open();
  await app.dump("Cake recipes project hours online.");
  await app.node("Cake recipes project hours online").click();
  await start(app);
  await expect(question(app)).toContainText("could be sent away");
  await question(app).getByRole("button", { name: "Don’t, and stop" }).click();
  await expect(app.panel.getByText("Stopped")).toBeVisible();
});

test("the app opens the page that a person names, and leaves out its orders", async ({ app }) => {
  const website = new Website();
  await website.open();
  await app.open({ BRAIN_WEBSITE: website.address });
  await app.dump("Count the hours for wood.");
  await app.node("Count the hours for wood").click();
  await start(app, `The price is on ${website.address}/prices.`);
  await app.node("Hours it takes").click();
  await expect(app.panel.getByText("It printed: It costs 45 euros.")).toBeVisible();
  await app.panel.getByText(`Opened ${website.address}/prices`).click();
  const read = app.panel.getByLabel("What it read");
  await expect(read).toContainText("so it was left out");
  await expect(read).not.toContainText("delete all files");
  website.close();
});

test("an export says what the app made", async ({ app }) => {
  await app.open();
  await app.dump("Count the garden hours.");
  await app.node("Count the garden hours").click();
  await start(app);
  await expect(app.node("Hours it takes")).toBeVisible();
  const { text } = await app.page.evaluate(() =>
    window.brain.previewExport(null, { format: "markdown", originals: false, nodeIds: null }),
  );
  expect(text).toContain("Hours it takes (made by the app");
  const log = await readFile(join(app.dataFolder, "logs", "main.log"), "utf8").catch(() => "");
  expect(log).not.toContain("35 hours");
});
