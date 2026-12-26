import { resolve } from "node:path";
import { expect, test } from "../app/app";

test("something is made for an idea with the real models", async ({ app }, info) => {
  await app.open({
    BRAIN_SCRIPTS: resolve("python"),
    BRAIN_PYTHON: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    BRAIN_BY_ITSELF: "1",
  });
  await expect(app.microphone).toBeEnabled();
  await app.byItself("Look things up");
  await app.byItself("Ask");
  await app.dump(
    "I want to save 1200 euros for a tent, and I can put away 80 euros each month. I was so happy at the lake.",
  );

  // It asks first, and goes on by itself once it may.
  const ok = app.page.getByRole("status").getByText("1 job needs your OK");
  await expect(ok).toBeVisible();
  await app.page.getByRole("button", { name: "Show what was made" }).click();
  await app.page.screenshot({ path: info.outputPath("asking.png") });
  await app.page.keyboard.press("Escape");
  await app.byItself("Auto");
  await expect(ok).toBeHidden();
  const made = async () => (await app.graph()).nodes.filter(({ kind }) => kind === "made");
  await expect.poll(async () => (await made()).length).toBe(1);
  const [{ title, notes }] = (await made()) as [Awaited<ReturnType<typeof made>>[0]];
  console.log(`${title}\n  ${notes[0]!.text}`);
  await app.node(title).click();
  await app.page.screenshot({ path: info.outputPath("made.png") });
  expect(notes[0]!.text).toMatch(/\b15\b/);

  const { jobs } = await app.page.evaluate(() => window.brain.getMaking(null));
  for (const step of jobs.flatMap(({ steps }) => steps)) {
    console.log(
      step.do === "run"
        ? `$ ${step.command}\n${step.output}`
        : `${step.do === "write" ? step.file : "Plan"}\n${step.text}`,
    );
  }
});
