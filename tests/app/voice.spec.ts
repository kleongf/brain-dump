import { type App, expect, test } from "./app";
import { hearFast, speech, WORDS_PER_SENTENCE } from "./speech";

const count = (words: number) => Array.from({ length: words }, (_, index) => index);

async function open(app: App, samples: Float32Array, env: Record<string, string> = {}) {
  await app.open({ FAKE_HEARS_NUMBERS: "1", ...env });
  await expect(app.microphone).toBeEnabled();
  await hearFast(app.page, samples);
}

/** Record all of it, up to the click that stops. */
async function record(app: App): Promise<void> {
  await app.microphone.click();
  await expect(app.page.locator("body")).toHaveAttribute("data-heard");
}

/** The pretend model ends each piece with a full stop. */
const piecesOf = (text: string) =>
  text
    .split(".")
    .filter((piece) => piece.trim())
    .map((piece) => piece.trim().split(" ").map(Number));

test("minutes of talking are cut at pauses, and no word is lost", async ({ app }) => {
  const words = 600;
  await open(app, speech(words, 0.9));
  await record(app);
  await app.microphone.click();
  await expect(app.textBox).not.toHaveValue("");
  const pieces = piecesOf(await app.textBox.inputValue());
  expect(pieces.flat()).toEqual(count(words));
  expect(pieces.length).toBeGreaterThan(5);
  for (const piece of pieces) expect(piece[0]! % WORDS_PER_SENTENCE).toBe(0);
});

test("talking without a pause is cut between words", async ({ app }) => {
  const words = 720;
  await open(app, speech(words, 0));
  await record(app);
  await app.microphone.click();
  await expect(app.textBox).not.toHaveValue("");
  const pieces = piecesOf(await app.textBox.inputValue());
  expect(pieces.flat()).toEqual(count(words));
  expect(pieces.length).toBeGreaterThan(1);
});

test("a part that fails can be written down again", async ({ app }) => {
  await open(app, speech(200, 0.9), { FAKE_TRANSCRIBING_FAILS_AT: "2" });
  await record(app);
  await app.microphone.click();
  await expect(app.page.getByText("A part of your recording could not be")).toBeVisible();
  const before = piecesOf(await app.textBox.inputValue()).flat();
  expect(before.length).toBeLessThan(200);
  await app.page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => piecesOf(await app.textBox.inputValue()).flat().length).toBe(200);
  const after = piecesOf(await app.textBox.inputValue()).flat();
  expect(after.toSorted((a, b) => a - b)).toEqual(count(200));
});

test("a long recording that was thrown away can be kept after all", async ({ app }) => {
  await open(app, speech(100, 0.9));
  await record(app);
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByText("The recording was thrown away.")).toBeVisible();
  await expect(app.textBox).toHaveValue("");
  await app.page.getByRole("button", { name: "Keep it" }).click();
  await expect(app.textBox).not.toHaveValue("");
  expect(piecesOf(await app.textBox.inputValue()).flat()).toEqual(count(100));
});

test("words go to the space where they were spoken", async ({ app }) => {
  await open(app, speech(16, 0.9));
  await app.page.getByRole("button", { name: "New space" }).click();
  await expect(app.space("New space")).toHaveAttribute("aria-current", "page");
  await record(app);
  await app.space("Overall").click();
  await expect(app.space("Overall")).toHaveAttribute("aria-current", "page");
  await app.microphone.click();
  await expect(app.page.getByText("Your words are waiting in the space")).toBeVisible();
  await expect(app.textBox).toHaveValue("");
  await app.space("New space").click();
  await expect(app.textBox).toHaveValue(`${count(16).join(" ")}.`);
});

test("a recording stops by itself after an hour", async ({ app }) => {
  await app.open({ FAKE_TRANSCRIBING_SECONDS: "0" });
  await expect(app.microphone).toBeEnabled();
  await hearFast(app.page, speech(100, 0.9), 3700);
  await app.microphone.click();
  await expect(app.page.getByText("Recording stopped after 60 minutes.")).toBeVisible();
  await expect(app.textBox).toHaveValue(/^(words from the microphone ?){30,}$/, {
    timeout: 20_000,
  });
});
