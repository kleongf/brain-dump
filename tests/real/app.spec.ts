import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type App, expect, test } from "../app/app";
import { hearFast } from "../app/speech";
import { DUMPS } from "../trial/dumps";

/**
 * The whole app with the real models, as a person uses it. The trial looks at
 * how good the graph is. This looks at whether everything works together.
 */
const REAL_MODELS = {
  BRAIN_SCRIPTS: resolve("python"),
  BRAIN_PYTHON: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
};
const RATE = 16_000;

async function open(app: App): Promise<void> {
  await app.open(REAL_MODELS);
  await expect(app.microphone).toBeEnabled();
}

/** The Mac reads it out loud, into a file. */
function readAloud(text: string): Float32Array {
  const folder = mkdtempSync(join(tmpdir(), "brain-dump-voice-"));
  const [words, sound] = [join(folder, "words.txt"), join(folder, "sound.wav")];
  writeFileSync(words, text);
  const format = ["--file-format=WAVE", `--data-format=LEI16@${RATE}`];
  execFileSync("say", ["-v", "Samantha", ...format, "-o", sound, "-f", words]);
  const bytes = readFileSync(sound);
  const start = bytes.indexOf("data") + 8;
  const samples = new Float32Array(Math.floor((bytes.length - start) / 2));
  for (let index = 0; index < samples.length; index++) {
    samples[index] = bytes.readInt16LE(start + index * 2) / 32768;
  }
  return samples;
}

const wordsOf = (text: string) => text.toLowerCase().match(/[a-z']+/g) ?? [];

/** How many words are wrong, missing, or too many, for each word that was said. */
function mistakes(said: string[], heard: string[]): number {
  let row = heard.map((_, index) => index + 1);
  row.unshift(0);
  for (const [index, word] of said.entries()) {
    const next = [index + 1];
    for (const [at, other] of heard.entries()) {
      next.push(Math.min(row[at]! + Number(word !== other), row[at + 1]! + 1, next[at]! + 1));
    }
    row = next;
  }
  return row.at(-1)! / said.length;
}

test("dumps become linked ideas, and a question finds them again", async ({ app }) => {
  await open(app);
  await app.dump(
    "The balcony gets six hours of sun, so I could grow tomatoes there. I have to call the dentist on Monday.",
  );
  const { nodes } = await app.graph();
  expect(nodes).toHaveLength(2);
  const todo = nodes.find(({ title }) => /dentist/i.test(title));
  expect(todo).toMatchObject({ kind: "todo" });
  expect(new Date(`${todo!.due}T12:00`).getDay()).toBe(1);

  // Another day, another thought that has to do with one of them.
  await app.dump("Homemade tomato sauce would be nice for winter, in big jars.");
  await expect(app.nodes).toHaveCount(3);
  const links = await app.links();
  expect(links).toHaveLength(1);
  expect(links[0]).toMatch(/tomato.* - .*(tomato|sauce)|sauce.* - .*tomato/i);

  await app.ask("What could I do with the tomatoes?");
  await expect(app.entries.last()).toContainText(/sauce/i);
  await expect(app.page.locator("[data-lit=true]").first()).toBeVisible();
});

test("a question goes on from the last answer", async ({ app }) => {
  await open(app);
  await app.dump(
    "I could grow tomatoes on the balcony, because it gets six hours of sun. The kitchen needs a new lamp, a green one like at my aunt's.",
  );
  await app.ask("What could I grow?");
  await expect(app.entries.last()).toContainText(/tomato/i);
  // Only the answer before it tells what is meant.
  await app.ask("and how much sun do they get there?");
  await expect(app.entries.last()).toContainText(/six|6/i);
  await app.ask("What did I say about the kitchen?");
  await expect(app.entries.last()).toContainText(/lamp/i);
  await app.ask("what color should it be?");
  await expect(app.entries.last()).toContainText(/green/i);
});

test("a page on the real web becomes ideas", async ({ app }) => {
  await open(app);
  const address = "https://en.wikipedia.org/wiki/Tomato_sauce";
  await app.dump(address);
  const { nodes } = await app.graph();
  console.log(nodes.map(({ title, notes }) => `${title} (${notes.length})`).join("\n"));
  expect(nodes.find(({ kind }) => kind === "source")).toMatchObject({
    title: "Tomato sauce",
    address,
  });
  expect(nodes.length).toBeGreaterThanOrEqual(6);
  const entry = app.entries.last();
  await entry.getByRole("button", { name: "Show its text" }).click();
  await expect(entry).toContainText(/tomatoes/i);
  // From the page's menus.
  await expect(entry).not.toContainText(/Jump to content|Create account/);
});

test("seven minutes of talking are written down, and no part is lost", async ({ app }) => {
  test.skip(process.platform !== "darwin", "The Mac reads the text out loud.");
  // Numbers are written in more than one way, so they would count as mistakes.
  const text = DUMPS.map(({ text }) => text)
    .filter((text) => !/\d/.test(text))
    .join("\n\n");
  const recording = readAloud(text);
  const minutes = recording.length / RATE / 60;
  await open(app);
  await hearFast(app.page, recording);
  await app.microphone.click();
  await expect(app.page.locator("body")).toHaveAttribute("data-heard");
  const start = Date.now();
  await app.microphone.click();
  await expect(app.textBox).not.toHaveValue("", { timeout: 5 * 60_000 });
  const seconds = (Date.now() - start) / 1000;
  const heard = await app.textBox.inputValue();
  const wrong = mistakes(wordsOf(text), wordsOf(heard));
  if (process.env.REAL_REPORT)
    writeFileSync(process.env.REAL_REPORT, `${text}\n\n---\n\n${heard}\n`);
  console.log(
    `${minutes.toFixed(1)} minutes, ${seconds.toFixed(0)} s to write down, ${(wrong * 100).toFixed(1)}% of the words are wrong`,
  );
  expect(minutes).toBeGreaterThan(5);
  expect(wrong).toBeLessThan(0.1);
});

test("a quiet room and a fan do not become words", async ({ app }) => {
  await open(app);
  for (const loudness of [0.002, 0.05]) {
    let last = 0;
    const noise = Float32Array.from({ length: 40 * RATE }, () => {
      last = 0.97 * last + 0.03 * (Math.random() * 2 - 1);
      return last * loudness * 10;
    });
    await hearFast(app.page, noise);
    await app.microphone.click();
    await expect(app.page.locator("body")).toHaveAttribute("data-heard");
    await app.microphone.click();
    await expect(app.page.getByText("I didn’t hear any words.").last()).toBeVisible();
    await expect(app.textBox).toHaveValue("");
    await app.page.reload();
    await expect(app.microphone).toBeEnabled();
  }
});
