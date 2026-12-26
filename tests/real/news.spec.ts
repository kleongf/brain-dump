import { resolve } from "node:path";
import { type App, expect, test } from "../app/app";
import { later } from "../app/later";
import { DUMPS } from "../trial/dumps";

/**
 * Do the ideas that come back really fit? Half of the trial's dumps are from two
 * weeks ago, and the others from the last days. It prints what the page says,
 * for a person to judge.
 */
const REAL_MODELS = {
  BRAIN_SCRIPTS: resolve("python"),
  BRAIN_PYTHON: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
};
const DAYS = 3;

const SPACES = [...new Set(DUMPS.map(({ space }) => space))];
const half = (which: "old" | "recent") =>
  SPACES.flatMap((space) => {
    const all = DUMPS.filter((dump) => dump.space === space);
    const middle = Math.ceil(all.length / 2);
    return which === "old" ? all.slice(0, middle) : all.slice(middle);
  });

async function open(app: App): Promise<void> {
  await app.open(REAL_MODELS);
  await expect(app.microphone).toBeEnabled();
}

test("older ideas that come back fit the last dumps", async ({ app }, info) => {
  test.setTimeout(30 * 60_000);
  await open(app);
  for (const { text } of half("old")) await app.dump(text);
  const old = new Set((await app.graph()).nodes.map(({ id }) => id));
  await app.close();
  later(app.dataFolder, { days: 14 });

  const recent = half("recent");
  const each = Math.ceil(recent.length / DAYS);
  const shown: string[] = [];
  for (let day = 0; day < DAYS; day++) {
    await open(app);
    for (const { text } of recent.slice(day * each, (day + 1) * each)) await app.dump(text);
    await app.close();
    later(app.dataFolder, { days: 1 });
    await open(app);
    const news = await app.page.evaluate(() => window.brain.getSinceLast());
    console.log(`\nDay ${day + 1}`);
    for (const { node, beside, reason } of news!.back) {
      expect(old).toContain(node.id);
      expect(shown).not.toContain(node.id);
      shown.push(node.id);
      const about = (one: typeof node) =>
        `${one.title} [${one.about}] ${one.notes.map(({ text }) => text).join("; ")}`;
      console.log(`- ${about(node)}\n    fits ${about(beside)}\n    ${reason || "(no reason)"}`);
    }
    if (news!.back.length) {
      await expect(app.page.getByRole("region", { name: "Worth another look" })).toBeVisible();
      await app.page.screenshot({ path: info.outputPath(`day-${day + 1}.png`) });
    }
    await app.close();
  }
  expect(shown.length).toBeGreaterThan(0);
  // The fixture closes it again.
  await open(app);
});
