import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Locator } from "@playwright/test";
import { type App, expect, test } from "./app";
import { seed, TOPICS } from "./sample";

const view = (app: App): Locator => app.page.getByTestId("graph");

/** Nothing moves any more. */
const still = (app: App) =>
  expect(view(app)).toHaveAttribute("data-drawing", "false", { timeout: 15_000 });

/** The name under an idea's ball. */
async function label(app: App, title: string): Promise<Locator> {
  const node = (await app.graph()).nodes.find((node) => node.title === title)!;
  return view(app).locator(`[data-label="${node.id}"]`);
}

/** Where an idea's ball is in the window. */
async function ball(app: App, title: string): Promise<{ x: number; y: number }> {
  const name = await label(app, title);
  // Some names are left out so that they cover nothing. Pointing at an idea always shows it.
  await app.node(title).hover();
  await expect(name).toHaveCSS("opacity", "1");
  await still(app);
  const box = (await name.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y - 10 };
}

/** The strongest of red, green, and blue in each pixel around a place in the window, from 0 to 255. */
async function pixels(
  app: App,
  { x, y }: { x: number; y: number },
  size: number,
): Promise<number[]> {
  // A picture of only a part comes out wrong for a hidden window.
  const picture = await app.page.screenshot();
  return app.page.evaluate(
    async ({ base64, x, y, size }) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))]),
      );
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      const scale = image.width / innerWidth;
      const corner = [(x - size / 2) * scale, (y - size / 2) * scale] as const;
      const { data } = context.getImageData(...corner, size, size);
      return Array.from({ length: size * size }, (_, index) =>
        Math.max(...data.subarray(index * 4, index * 4 + 3)),
      );
    },
    { base64: picture.toString("base64"), x, y, size },
  );
}

/**
 * How many pixels of an idea shine, given its place from `ball`. Not only at that
 * place, because a solid with a flat side at the bottom ends further above its
 * name. The name starts right under this square.
 */
const shining = async (app: App, { x, y }: { x: number; y: number }) =>
  (await pixels(app, { x, y: y - 23 }, 60)).filter((one) => one > 170).length;

/** Counts from now on how often the graphics card is asked to draw. */
async function countDrawings(app: App): Promise<() => Promise<number>> {
  await app.page.evaluate(() => {
    const counted = window as unknown as { drawings: number };
    counted.drawings = 0;
    // Every drawing paints the balls with this call.
    const name = "drawElementsInstanced";
    const calls = WebGL2RenderingContext.prototype as unknown as Record<string, () => void>;
    calls[name] = new Proxy(calls[name]!, {
      apply(draw, context, args) {
        counted.drawings++;
        return Reflect.apply(draw, context, args) as void;
      },
    });
  });
  return () => app.page.evaluate(() => (window as unknown as { drawings: number }).drawings);
}

/** Long enough for 30 drawings, if anything were drawing. */
const thirtyFrames = (app: App) =>
  app.page.evaluate(async () => {
    for (let frame = 0; frame < 30; frame++) await new Promise(requestAnimationFrame);
  });

test("ideas glow in the sky, and nothing is drawn once they are at rest", async ({ app }, info) => {
  seed(app.dataFolder);
  await app.open();
  await expect(app.nodes).toHaveCount(36);
  await still(app);
  await app.page.screenshot({ path: info.outputPath("everything.png") });
  const place = await ball(app, "Grow tomatoes on the balcony");
  expect(await shining(app, place)).toBeGreaterThan(300);

  const drawings = await countDrawings(app);
  await thirtyFrames(app);
  expect(await drawings()).toBe(0);
  await app.page.mouse.move(place.x, place.y);
  await expect.poll(drawings).toBeGreaterThan(0);
  await still(app);
  const before = await drawings();
  await thirtyFrames(app);
  expect(await drawings()).toBe(before);
});

test("the graph is as sharp as the screen that the window moves to", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  await still(app);
  const canvas = view(app).locator("canvas");
  const sharpness = () =>
    canvas.evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);
  const ratio = await app.page.evaluate(() => devicePixelRatio);
  expect(await sharpness()).toBeCloseTo(ratio, 1);
  const screen = await app.page.context().newCDPSession(app.page);
  const other = { width: 0, height: 0, deviceScaleFactor: ratio + 1, mobile: false };
  await screen.send("Emulation.setDeviceMetricsOverride", other);
  await expect.poll(sharpness).toBeCloseTo(ratio + 1, 1);
});

test("a click on a ball flies to the idea, and a click on the sky closes it", async ({
  app,
}, info) => {
  seed(app.dataFolder);
  await app.open();
  await still(app);
  const title = "Each episode opens one machine";
  const { x, y } = await ball(app, title);
  await app.page.mouse.click(x, y);
  await expect(app.panel).toHaveAccessibleName(title);
  await expect(app.node(title)).toHaveAttribute("aria-pressed", "true");
  await still(app);
  await app.page.screenshot({ path: info.outputPath("one-idea.png") });
  // It ends in the middle of what the panel leaves free.
  const area = (await view(app).boundingBox())!;
  const panel = (await app.panel.boundingBox())!;
  const now = await ball(app, title);
  expect(Math.abs(now.x - (area.x + 44 + panel.x) / 2)).toBeLessThan(25);
  expect(Math.abs(now.y - (area.y + area.height / 2))).toBeLessThan(40);

  await app.page.mouse.click(area.x + 80, area.y + 70);
  await expect(app.panel).toHaveCount(0);
});

test("dragging turns the view, scrolling zooms, and a button shows everything again", async ({
  app,
}) => {
  test.slow();
  seed(app.dataFolder);
  await app.open();
  await still(app);
  // Some of them may be where turning moves them only towards the back.
  const titles = [
    "Grow tomatoes on the balcony",
    "Each episode opens one machine",
    "One new recipe every Sunday",
    "Never the same way twice in a week",
  ];
  const places = async () => {
    const found = [];
    for (const title of titles) found.push(await ball(app, title));
    return found;
  };
  const start = await places();
  const area = (await view(app).boundingBox())!;
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  await app.page.mouse.move(middle.x, middle.y);
  await app.page.mouse.down();
  await app.page.mouse.move(middle.x + 120, middle.y + 10, { steps: 6 });
  await app.page.mouse.up();
  await still(app);
  // Turning is not a click.
  await expect(app.panel).toHaveCount(0);
  const turned = await places();
  const moved = turned.map(({ x }, index) => Math.abs(x - start[index]!.x));
  expect(Math.max(...moved)).toBeGreaterThan(15);

  const across = async () => {
    const boxes = await view(app)
      .locator("[data-label]")
      .evaluateAll((names) =>
        names
          .filter((name) => (name as HTMLElement).style.opacity === "1")
          .map((name) => name.getBoundingClientRect().x),
      );
    return Math.max(...boxes) - Math.min(...boxes);
  };
  const wide = await across();
  await app.page.mouse.move(middle.x, middle.y);
  await app.page.mouse.wheel(0, 1500);
  await expect.poll(across).toBeLessThan(wide * 0.8);
  await still(app);
  await app.page.getByRole("button", { name: "Show everything" }).click();
  await still(app);
  expect(await across()).toBeGreaterThan(wide * 0.7);
});

test("ideas that a question found light up, and the others go dim", async ({ app }, info) => {
  seed(app.dataFolder);
  await app.open();
  await still(app);
  await app.ask("What about tomatoes?");
  await expect(app.node("Grow tomatoes on the balcony")).toHaveAttribute("data-lit", "true");
  await expect(app.page.getByText(/^\d+ ideas found$/)).toBeVisible();
  await still(app);
  await app.page.screenshot({ path: info.outputPath("found.png") });
  const { nodes } = await app.graph();
  const opacity = (title: string) =>
    label(app, title).then((name) => name.evaluate((element) => element.style.opacity));
  const lit = await app.nodes.evaluateAll((marks) =>
    marks
      .filter((mark) => (mark as HTMLElement).dataset.lit === "true")
      .map((mark) => mark.textContent),
  );
  expect(lit.length).toBeLessThan(nodes.length);
  expect(await shining(app, await ball(app, "Grow tomatoes on the balcony"))).toBeGreaterThan(700);
  for (const { title } of nodes) {
    if (!lit.includes(title)) expect(await opacity(title), title).not.toBe("1");
  }

  await app.page.getByRole("button", { name: "Stop highlighting" }).click();
  await expect(app.page.locator("[data-lit=true]")).toHaveCount(0);
});

test("ideas stay where they were, after new ones come and after a restart", async ({ app }) => {
  seed(app.dataFolder, 12);
  await app.open();
  await still(app);
  const places = async () =>
    new Map((await app.graph()).nodes.map(({ title, place }) => [title, place!]));
  await expect.poll(async () => [...(await places()).values()].includes(null!)).toBe(false);
  const first = await places();

  await app.page.getByRole("radio", { name: "List" }).click();
  await app.page.getByRole("radio", { name: "Graph" }).click();
  await still(app);
  expect(await places()).toEqual(first);

  await app.dump("Dry the tomatoes in the sun. Paint the balcony railing.");
  await expect.poll(async () => [...(await places()).values()].includes(null!)).toBe(false);
  await still(app);
  const second = await places();
  expect(second.size).toBe(14);
  for (const [title, place] of first) {
    const moved = Math.hypot(...place.map((from, axis) => second.get(title)![axis]! - from));
    expect(moved, title).toBeLessThan(35);
  }

  await app.close();
  await app.open();
  await still(app);
  await expect(app.nodes).toHaveCount(14);
  expect(await places()).toEqual(second);
});

test("the keyboard reaches every idea, and shows its name in the sky", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  await still(app);
  await app.nodes.nth(3).focus();
  await app.page.keyboard.press("Tab");
  await expect(app.nodes.nth(4)).toBeFocused();
  const title = (await app.nodes.nth(4).textContent())!;
  await expect(await label(app, title)).toHaveCSS("opacity", "1");
  await app.page.keyboard.press("Enter");
  await expect(app.panel).toHaveAccessibleName(title);
});

test("topics have names in the sky, which lead to their ideas", async ({ app }, info) => {
  // It points at many ideas, one after the other.
  test.slow();
  seed(app.dataFolder);
  await app.open();
  const topics = view(app).getByRole("list", { name: "Topics" }).getByRole("button");
  // They change until the meaning of all ideas is known and every topic has a name.
  await expect(async () => {
    const shown = (await app.graph()).topics.filter(({ nodeIds }) => nodeIds.length > 2);
    expect(await topics.allTextContents()).toEqual(shown.map(({ name }) => name));
    expect(shown.map(({ name }) => name).sort()).toEqual(Object.keys(TOPICS).sort());
  }).toPass({ timeout: 15_000 });
  await still(app);
  const { nodes, topics: all } = await app.graph();
  // Where topics end up depends on when their names came. A name without a good place is left out.
  const readable = await topics.evaluateAll((names) =>
    names.filter((name) => getComputedStyle(name).opacity === "1").map((name) => name.textContent),
  );
  expect(readable.length).toBeGreaterThan(1);
  const [chosen, other] = readable.map((name) => topics.filter({ hasText: name }));
  const { nodeIds } = all.find(({ name }) => name === readable[0])!;
  const title = nodes.find(({ id }) => id === nodeIds[0])!.title;
  const far = await ball(app, title);

  // Each name is closest to an idea of its own.
  const boxes = await Promise.all(
    readable.map(async (name) => ({
      name,
      ...(await topics.filter({ hasText: name }).boundingBox())!,
    })),
  );
  const sky = (await view(app).boundingBox())!;
  const spots: { id: string; from: number; to: number; y: number }[] = [];
  for (const { id, title } of nodes) {
    // Most ideas are above their name. The others have to be pointed at.
    const name = await label(app, title);
    if ((await name.evaluate((element) => getComputedStyle(element).opacity)) !== "1") {
      await app.node(title).hover();
      await expect(name).toHaveCSS("opacity", "1");
    }
    const { x, y, width } = (await name.boundingBox())!;
    const middle = x + width / 2;
    // At the edge, a name is moved into view, and its idea may be further out.
    const from = x < sky.x + 46 ? sky.x : middle;
    const to = x + width > sky.x + sky.width - 6 ? sky.x + sky.width : middle;
    spots.push({ id, from, to, y: y - 10 });
  }
  for (const { name, x, y, width, height } of boxes) {
    const ids = all.find((topic) => topic.name === name)!.nodeIds;
    const away = (spot: (typeof spots)[number]) =>
      Math.hypot(
        Math.max(x - spot.to, 0, spot.from - x - width),
        Math.max(y - spot.y, 0, spot.y - y - height),
      );
    const own = spots.filter(({ id }) => ids.includes(id));
    const others = spots.filter(({ id, from, to }) => !ids.includes(id) && from === to);
    // How far a ball is above its name depends on its size, so this is not exact.
    expect(Math.min(...own.map(away)), `next to “${name}”`).toBeLessThan(
      Math.min(...others.map(away)) + 10,
    );
  }

  // Pointing at a name shows what belongs to it.
  const outside = nodes.find(({ id }) => !nodeIds.includes(id))!;
  const box = (await chosen!.boundingBox())!;
  await app.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(other!).toHaveCSS("opacity", "0.4");
  await still(app);
  // It does not move away from the pointer.
  expect(await chosen!.boundingBox()).toEqual(box);
  await expect(view(app).locator(`[data-label="${outside.id}"]`)).not.toHaveCSS("opacity", "1");
  await still(app);
  await app.page.screenshot({ path: info.outputPath("one-topic.png") });

  await app.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await still(app);
  await expect(app.panel).toHaveCount(0);
  await app.page.screenshot({ path: info.outputPath("inside-a-topic.png") });
  const near = await ball(app, title);
  expect(near).not.toEqual(far);
  for (const id of nodeIds) {
    const { x, y } = await ball(app, nodes.find((node) => node.id === id)!.title);
    const area = (await view(app).boundingBox())!;
    expect(x > area.x && x < area.x + area.width && y > area.y).toBe(true);
  }

  // The same with the keyboard.
  await app.page.getByRole("button", { name: "Show everything" }).click();
  await still(app);
  await topics.first().focus();
  await app.page.keyboard.press("Tab");
  await expect(topics.nth(1)).toBeFocused();
  await expect(topics.nth(1)).toHaveCSS("opacity", "1");
  await expect(topics.first()).not.toHaveCSS("opacity", "1");
  await app.page.keyboard.press("Enter");
  await still(app);
});

test("what is dumped together finds its topic, and the topic gets a name", async ({ app }) => {
  await app.open();
  await app.dump(
    "Plant tomatoes in spring. Water the tomatoes daily. Tie tomatoes to a stick. Paint the fence.",
  );
  const topics = view(app).getByRole("list", { name: "Topics" }).getByRole("button");
  await expect(topics).toHaveText(["All about tomato"]);
  await still(app);
  await app.dump("Tomatoes need sun.");
  await expect.poll(async () => (await app.graph()).topics[0]!.nodeIds.length).toBe(4);
  await expect(topics).toHaveText(["All about tomato"]);
  const list = await app.openList();
  await expect(list.getByRole("region", { name: "All about tomato" })).toBeVisible();
  await expect(list.getByRole("region", { name: "Other ideas" })).toContainText("Paint the fence");
});

test("ideas that do not name their subject are in its topic as well", async ({ app }) => {
  await app.open();
  await app.dump(
    "For the podcast, hang up blankets. Record grandfather's bakery. Find old photos. Separately, fix that door.",
  );
  const topicOf = async () => (await app.graph()).topics.map(({ nodeIds }) => nodeIds.length);
  await expect.poll(topicOf).toEqual([3]);
  const names = view(app).getByRole("list", { name: "Topics" }).getByRole("button");
  await expect(names).toHaveText(["Podcast"]);
  const list = await app.openList();
  const others = list.getByRole("region", { name: "Other ideas" });
  await expect(others.getByRole("button", { name: /door/ })).toBeVisible();
  await expect(others.getByRole("button", { name: /photos/ })).toHaveCount(0);

  // As a version that did not know this left them.
  await app.close();
  const db = new DatabaseSync(join(app.dataFolder, "ideas.db"));
  db.exec("UPDATE nodes SET about = NULL; DELETE FROM vectors; DELETE FROM topic_vectors");
  db.exec("DELETE FROM topics");
  db.close();
  await app.open();
  await expect(app.node("Find old photos")).toBeVisible();
  await expect.poll(topicOf).toEqual([3]);

  // Whoever looks for the podcast wants to see all of it.
  await app.page.keyboard.press("Meta+k");
  await app.page.getByRole("searchbox", { name: "Find ideas" }).fill("podcast");
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  await expect(found).toHaveCount(3);
});

test("without a graphics card, the ideas can still be opened", async ({ app }) => {
  seed(app.dataFolder, 5);
  await app.open();
  await app.page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await app.page.reload();
  await expect(app.page.getByText(/The 3D view can’t start/)).toBeVisible();
  await app.nodes.first().click();
  await expect(app.panel).toBeVisible();
  // three.js writes why to the console.
  app.problems.length = 0;
});

test("a thousand ideas open quickly and move smoothly", async ({ app }, info) => {
  seed(app.dataFolder, 1000);
  await app.open();
  await expect(app.nodes).toHaveCount(1000);
  await still(app);
  await app.page.screenshot({ path: info.outputPath("thousand.png") });
  // All the light together must not wash out the sky, which is the darkest part between the balls.
  const area = (await view(app).boundingBox())!;
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const around = (await pixels(app, middle, 120)).sort((one, other) => one - other);
  expect(around[Math.floor(around.length / 10)]).toBeLessThan(130);
  const drawings = await countDrawings(app);
  await app.nodes.first().click();
  await expect(app.panel).toBeVisible();
  await still(app);
  // The flight takes about a second.
  expect(await drawings()).toBeGreaterThan(process.env.CI ? 2 : 15);
});

test("ideas are Platonic solids, or balls if one prefers", async ({ app }, info) => {
  seed(app.dataFolder);
  await app.open();
  // Without names, because where they go depends on where they were.
  const picture = async (name: string, style?: string) => {
    await still(app);
    const taken = await app.page.screenshot({ path: info.outputPath(name), style });
    return createHash("sha256").update(taken).digest("hex");
  };
  const nameless = ".graph-label { visibility: hidden }";
  const toggle = () => app.page.getByRole("switch", { name: "Ideas as Platonic solids" });
  const choose = async (on: boolean) => {
    await app.page.keyboard.press("Meta+Comma");
    await expect(toggle()).toBeChecked({ checked: !on });
    await toggle().click();
    await expect(toggle()).toBeChecked({ checked: on });
    await app.page.keyboard.press("Meta+Comma");
    await expect(toggle()).toHaveCount(0);
  };
  // Again while topics are still being named, because that changes the picture as well.
  await expect(async () => {
    const solids = await picture("solids.png", nameless);
    await choose(false);
    const balls = await picture("balls.png", nameless);
    await choose(true);
    // Each idea has the shape that it had before.
    expect(await picture("solids-again.png", nameless)).toBe(solids);
    expect(balls).not.toBe(solids);
  }).toPass({ timeout: 20_000 });

  await app.nodes.first().click();
  await picture("close.png");
  await choose(false);
  await app.close();
  await app.open();
  await still(app);
  await app.page.keyboard.press("Meta+Comma");
  await expect(toggle()).toBeChecked({ checked: false });
});
