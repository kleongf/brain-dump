import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type App, expect, test } from "../app/app";
import { make, MEANING_SIZE, titleOf } from "./make";

const SIZES = (process.env.SCALE_IDEAS ?? "1000,5000,10000").split(",").map(Number);
/** Where the made-up ideas are kept, because making them takes a while. Playwright empties its own folder. */
const KEPT = resolve(".sample/scale");
const REPORT = resolve(process.env.SCALE_REPORT ?? "test-results/scale.json");
const report: Record<string, Record<string, number>> = {};

/** What a step was like: how long it took, and for how long nothing answered. */
interface Watched {
  took: number;
  /** The longest time that the window did not answer. */
  window: number;
  /** The longest time that the main process did not answer. */
  main: number;
}

/** What the test keeps inside both processes. */
interface Notes {
  held: number;
  /**
   * How long the app worked on each drawing. The time between them says nothing
   * here, because a hidden window also pauses when there is nothing to do.
   */
  drawings: number[];
}

/** Notes in both processes how long they were held up. */
async function startWatching(app: App): Promise<void> {
  const watchTimer = () => {
    const notes = globalThis as unknown as Notes;
    notes.held = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      notes.held = Math.max(notes.held, now - last);
      last = now;
    }, 4);
  };
  await app.electron.evaluate(watchTimer);
  await app.page.evaluate(watchTimer);
  await app.page.evaluate(() => {
    const notes = globalThis as unknown as Notes;
    notes.drawings = [];
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) =>
      ask((now) => {
        const start = performance.now();
        draw(now);
        notes.drawings.push(performance.now() - start);
      });
  });
}

function takeHeld(): number {
  const notes = globalThis as unknown as Notes;
  const { held } = notes;
  notes.held = 0;
  return held;
}
const drawn = (app: App) =>
  app.page.evaluate(() => (globalThis as unknown as Notes).drawings.splice(0));

/** What `act` clicks is found by CSS. To find it by its role takes the test seconds with so many marks. */
async function watch(app: App, act: () => Promise<unknown>): Promise<Watched> {
  await app.page.evaluate(takeHeld);
  await app.electron.evaluate(takeHeld);
  const start = performance.now();
  await act();
  const took = performance.now() - start;
  return {
    took,
    window: await app.page.evaluate(takeHeld),
    main: await app.electron.evaluate(takeHeld),
  };
}

const middle = (numbers: number[]) =>
  numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;

/** Several times, and the one in the middle of each number. */
async function often(times: number, act: (turn: number) => Promise<Watched>): Promise<Watched> {
  const all: Watched[] = [];
  // Where it takes long, once is enough.
  const end = performance.now() + 10_000;
  for (let turn = 0; turn < times && (!turn || performance.now() < end); turn++) {
    all.push(await act(turn));
  }
  const of = (key: keyof Watched) => middle(all.map((one) => one[key]));
  return { took: of("took"), window: of("window"), main: of("main") };
}

/** Until nothing has been going on for a while, such as sorting into topics. */
async function quiet(app: App): Promise<void> {
  let calm = 0;
  let before = new Map<number, number>();
  /** How much of the last quarter of a second the busiest process has worked. */
  const work = async () => {
    const now = new Map(
      await app.electron.evaluate(({ app }) =>
        app.getAppMetrics().map(({ pid, cpu }) => [pid, cpu.cumulativeCPUUsage ?? 0] as const),
      ),
    );
    const most = Math.max(...[...now].map(([pid, used]) => used - (before.get(pid) ?? 0)));
    before = now;
    return most / 0.25;
  };
  await expect
    .poll(async () => (calm = (await work()) < 0.2 ? calm + 1 : 0), {
      intervals: [250],
      timeout: 400_000,
    })
    .toBeGreaterThanOrEqual(5);
}

const still = (app: App) =>
  expect(app.page.getByTestId("graph")).toHaveAttribute("data-drawing", "false", {
    timeout: 400_000,
  });

const memory = (app: App) =>
  app.electron.evaluate(({ app }) =>
    Object.fromEntries(
      app.getAppMetrics().map(({ type, memory }) => [type, memory.workingSetSize / 1024]),
    ),
  );

/** Waits inside the window, because asking it from here takes long with thousands of marks. */
const until = <Arg extends string | number>(app: App, test: (arg: Arg) => boolean, arg: Arg) =>
  app.page.waitForFunction(test as (arg: unknown) => boolean, arg, {
    polling: "raf",
    timeout: 60_000,
  });

const untilThere = (app: App, selector: string, atLeast = 1) =>
  app.page.waitForFunction(
    ({ selector, atLeast }) => document.querySelectorAll(selector).length >= atLeast,
    { selector, atLeast },
    { polling: "raf", timeout: 60_000 },
  );

/** Made once. The app has then sorted them into topics already, and given those names. */
async function prepare(count: number, app: App, env: Record<string, string>): Promise<void> {
  const kept = join(KEPT, `${count}`);
  if (!existsSync(kept)) {
    make(app.dataFolder, count);
    await app.open(env);
    await quiet(app);
    await app.close();
    cpSync(app.dataFolder, `${kept}.making`, { recursive: true, filter: isData });
    renameSync(`${kept}.making`, kept);
    rmSync(app.dataFolder, { recursive: true });
    mkdirSync(app.dataFolder);
  }
  cpSync(kept, app.dataFolder, { recursive: true });
}
const isData = (path: string) =>
  !basename(path).includes(".") || basename(path).startsWith("ideas.db");

for (const count of SIZES) {
  test(`${count.toLocaleString("en")} ideas`, async ({ app }) => {
    const numbers: Record<string, number> = {};
    report[count] = numbers;
    const note = (name: string, { took, window, main }: Watched) => {
      numbers[`${name}: took`] = took;
      numbers[`${name}: window held up`] = window;
      numbers[`${name}: main held up`] = main;
    };
    const env = { FAKE_MEANING_SIZE: `${MEANING_SIZE}` };

    await prepare(count, app, env);

    const start = performance.now();
    await app.open(env);
    await untilThere(app, "[data-idea]", count);
    numbers["start: ideas shown"] = performance.now() - start;
    await startWatching(app);
    await quiet(app);
    await still(app);
    numbers["start: all calm"] = performance.now() - start;
    for (const [type, size] of Object.entries(await memory(app))) {
      numbers[`memory: ${type} (MB)`] = size;
    }

    // ── the 3D view ─────────────────────────────────────
    const area = (await app.page.getByTestId("graph").boundingBox())!;
    const center = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
    const drawings = async (name: string, act: () => Promise<void>) => {
      await drawn(app);
      await act();
      const times = (await drawn(app)).toSorted((a, b) => a - b);
      numbers[`${name}: usual drawing`] = middle(times);
      numbers[`${name}: slow drawing`] = times[Math.floor(times.length * 0.95)]!;
      numbers[`${name}: drawings`] = times.length;
    };
    // Where every drawing takes long, a few are enough.
    const forAWhile = async (steps: number, act: (step: number) => Promise<void>) => {
      const end = performance.now() + 5000;
      for (let step = 1; step <= steps && performance.now() < end; step++) await act(step);
    };
    const turn = async () => {
      await app.page.mouse.move(center.x, center.y);
      await app.page.mouse.down();
      await forAWhile(60, async (step) => {
        await app.page.mouse.move(center.x + step * 4, center.y + step);
        await app.page.waitForTimeout(8);
      });
      await app.page.mouse.up();
    };
    await drawings("turn", turn);
    await still(app);
    await drawings("zoom", () =>
      forAWhile(40, async () => {
        await app.page.mouse.wheel(0, -60);
        await app.page.waitForTimeout(12);
      }),
    );
    await still(app);
    await drawings("turn from close", turn);
    await still(app);
    await app.page.getByRole("button", { name: "Show everything" }).click();
    await still(app);

    const mark = (idea: number) => app.page.locator("[data-idea]").nth(idea);
    note(
      "point at an idea",
      await often(5, async (turn) => {
        await mark(turn * 7).scrollIntoViewIfNeeded();
        await still(app);
        return watch(app, async () => {
          await mark(turn * 7).hover();
          await untilThere(app, ".graph-mark[data-hovered]");
        });
      }),
    );
    note(
      "open an idea",
      await often(5, (turn) =>
        watch(app, async () => {
          await mark(20 + turn * 3).click();
          await untilThere(app, "aside");
        }),
      ),
    );
    await still(app);
    await app.page.getByRole("button", { name: "Close", exact: true }).click();
    await still(app);

    // ── search, questions, and dumps ────────────────────
    await app.page.keyboard.press("Meta+k");
    const box = app.page.locator("input[aria-label='Find ideas']");
    // Not the first few: a "5" also finds 5000 to 5999, which can crowd out the idea itself.
    const wanted = (turn: number) => titleOf(turn * 97 + 102);
    note(
      "search",
      await often(5, (turn) =>
        watch(app, async () => {
          await box.fill(wanted(turn));
          await until(
            app,
            (title) =>
              document
                .querySelector("[aria-label='Found ideas'][aria-busy=false]")
                ?.textContent.includes(title) ?? false,
            wanted(turn),
          );
        }),
      ),
    );
    await app.page.keyboard.press("Escape");
    const textBox = app.page.locator("textarea");
    const done = async (text: string, mode: "Dump" | "Ask") => {
      await app.choose(mode);
      const before = await app.page.evaluate(
        () => document.querySelectorAll("[data-entry=done]").length,
      );
      return watch(app, async () => {
        await textBox.fill(text);
        await textBox.press("Enter");
        await untilThere(app, "[data-entry=done]", before + 1);
      });
    };
    const words = ["lantern", "bicycle", "violin"];
    note("ask", await often(3, (turn) => done(`What about the ${words[turn]}?`, "Ask")));
    await app.page.getByRole("button", { name: "Stop highlighting" }).click();
    await still(app);
    note(
      "dump",
      await often(3, async (turn) => {
        const title = `Repair the ${words[turn]} tomorrow`;
        const it = await done(`${title}.`, "Dump");
        const shown = await watch(app, () =>
          until(
            app,
            (title) =>
              [...document.querySelectorAll("[data-idea]")]
                .slice(-5)
                .some((mark) => mark.textContent === title),
            title,
          ),
        );
        await quiet(app);
        await still(app);
        return {
          took: it.took + shown.took,
          window: Math.max(it.window, shown.window),
          main: Math.max(it.main, shown.main),
        };
      }),
    );

    // ── the list ────────────────────────────────────────
    note(
      "open the list",
      await watch(app, async () => {
        await app.page.locator("[role=radio]", { hasText: "List" }).click();
        await untilThere(app, "[aria-label=List] li", 10);
        await app.page.evaluate(() => new Promise(requestAnimationFrame));
      }),
    );
    const filter = app.page.locator("input[aria-label='Filter the list']");
    note(
      "filter the list",
      await often(5, (turn) =>
        watch(app, async () => {
          await filter.fill(titleOf(turn * 41 + 3));
          await until(
            app,
            (title) =>
              document.querySelector("[aria-label=List]")!.textContent.includes(title) &&
              document.querySelectorAll("[aria-label=List] li").length < 200,
            titleOf(turn * 41 + 3),
          );
        }),
      ),
    );
    await filter.fill("");
    await untilThere(app, "[aria-label=List] li", 10);
    note(
      "tick a todo",
      await often(3, () =>
        watch(app, async () => {
          const box = app.page.locator("[aria-label=List] [role=checkbox]").first();
          const name = (await box.getAttribute("aria-label"))!;
          await box.click();
          await until(
            app,
            (name) =>
              document.querySelector("[aria-label=List] [role=checkbox]")?.ariaLabel !== name,
            name,
          );
        }),
      ),
    );
    await quiet(app);

    // ── export ──────────────────────────────────────────
    note(
      "export",
      await watch(app, async () => {
        await app.page.locator("button[aria-label=Export]").click();
        await until(
          app,
          (least) => (document.querySelector("pre")?.textContent.length ?? 0) > least,
          1000,
        );
        await app.page.evaluate(() => new Promise(requestAnimationFrame));
      }),
    );
    await app.page.keyboard.press("Escape");
    for (const [type, size] of Object.entries(await memory(app))) {
      numbers[`memory at the end: ${type} (MB)`] = size;
    }
  });
}

test.afterAll(() => {
  mkdirSync(join(REPORT, ".."), { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
  const names = [...new Set(Object.values(report).flatMap((numbers) => Object.keys(numbers)))];
  console.table(
    Object.fromEntries(
      names.map((name) => [
        name,
        Object.fromEntries(
          Object.entries(report).map(([count, numbers]) => [
            count,
            Math.round((numbers[name] ?? NaN) * 10) / 10,
          ]),
        ),
      ]),
    ),
  );
});
