import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type App, expect, test } from "./app";

/** Drags files over the graph, as the system does, and lets go. */
async function drag(app: App, paths: string[]) {
  const session = await app.page.context().newCDPSession(app.page);
  const { x, y, width } = (await app.page.getByRole("main").boundingBox())!;
  const step = (type: "dragEnter" | "dragOver" | "drop") =>
    session.send("Input.dispatchDragEvent", {
      type,
      x: x + width - 100,
      y: y + 200,
      data: { items: [], files: paths.map((path) => resolve(path)), dragOperationsMask: 1 },
    });
  await step("dragEnter");
  await step("dragOver");
  return {
    drop: () => step("drop"), // The driver cannot say this one itself.
    leave: () =>
      app.page.evaluate(() =>
        document.body.dispatchEvent(new DragEvent("dragleave", { bubbles: true })),
      ),
  };
}

/** Pastes into the text box what another app would have copied. */
async function paste(app: App, what: { files?: [string, string][]; data?: [string, string][] }) {
  await app.textBox.evaluate((box, { files = [], data = [] }) => {
    const clipboardData = new DataTransfer();
    for (const [name, text] of files) clipboardData.items.add(new File([text], name));
    for (const [type, text] of data) clipboardData.setData(type, text);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    box.setAttribute("data-taken", String(!box.dispatchEvent(event)));
  }, what);
  return (await app.textBox.getAttribute("data-taken")) === "true";
}

const hint = (app: App) => app.page.getByText("Drop files to add them");

test("files can be dropped anywhere in the window", async ({ app }) => {
  await app.open();
  const left = await drag(app, ["tests/files/garden.docx"]);
  await expect(hint(app)).toBeVisible();
  await left.leave();
  await expect(hint(app)).toBeHidden();
  await expect(app.entries).toHaveCount(0);

  const { drop } = await drag(app, ["tests/files/garden.docx", "tests/files/harbour.pdf"]);
  await drop();
  await expect(hint(app)).toBeHidden();
  await expect(app.entries).toHaveCount(2);
  await expect(app.entries.first()).toContainText("garden.docx");
  await expect(app.entries.last()).toContainText("harbour.pdf");
  await expect(app.entries.last()).toHaveAttribute("data-entry", "done");
  await expect(app.node("harbour.pdf")).toBeVisible();

  await app.entries.last().getByRole("button", { name: "Show its text" }).click();
  await expect(app.entries.last()).toContainText("Mooring a sailboat costs 42 crowns");
  await app.entries.last().getByRole("button", { name: "Show less" }).click();
  await expect(app.entries.last()).not.toContainText("Mooring a sailboat");
});

test("files that cannot be used say why, and the others still go in", async ({ app }) => {
  await app.open();
  const folder = join(app.dataFolder, "My notes");
  const film = join(app.dataFolder, "film.txt");
  await mkdir(folder);
  await writeFile(film, Buffer.alloc(20 * 1024 * 1024 + 1, "a"));
  await (await drag(app, [folder, "tests/files/scan.pdf", film, "tests/files/garden.docx"])).drop();
  await expect(app.page.getByText("“My notes” is a folder.")).toBeVisible();
  await expect(app.page.getByText("“scan.pdf” has no text in it.")).toBeVisible();
  await expect(app.page.getByText("“film.txt” is larger than 20 MB.")).toBeVisible();
  await expect(app.entries).toHaveCount(1);
  await expect(app.entries).toContainText("garden.docx");
});

test("copied files can be pasted, and copied text stays text", async ({ app }) => {
  await app.open();
  expect(await paste(app, { files: [["trees.md", "Plant a tree."]] })).toBe(true);
  await expect(app.entries.last()).toContainText("trees.md");
  await expect(app.entries.last()).toHaveAttribute("data-entry", "done");
  // The file has a ball in the sky as well.
  const graph = app.page.getByTestId("graph");
  await expect(app.node("trees.md")).toBeVisible();
  await expect(graph).toHaveAttribute("data-drawing", "false", { timeout: 15_000 });
  await app.node("trees.md").hover();
  const name = graph.locator("[data-label]", { hasText: "trees.md" });
  await expect(name).toHaveCSS("opacity", "1");
  expect((await name.boundingBox())!.y).toBeGreaterThan((await graph.boundingBox())!.y + 20);
  await expect(app.node("Plant a tree")).toBeVisible();
  await expect(app.textBox).toHaveValue("");

  // Word also copies a picture of the text.
  const word = {
    files: [["image.png", "…"]] as [string, string][],
    data: [
      ["text/plain", "Buy a kite."],
      ["text/html", "<b>Buy a kite.</b>"],
    ] as [string, string][],
  };
  expect(await paste(app, word)).toBe(false);
  expect(await paste(app, { files: [["shot.png", "\u0000"]] })).toBe(true);
  await expect(app.page.getByText("“shot.png” can’t be used.")).toBeVisible();
  await expect(app.entries).toHaveCount(1);
});

test("a file that takes long to read shows that it is coming", async ({ app }) => {
  await app.open();
  const pages = join(app.dataFolder, "pages.txt");
  await writeFile(pages, "Plant a tree.");
  // Holds up the reading of the file until the test has looked.
  await app.page.evaluate(() => {
    File.prototype.arrayBuffer = async function (this: File) {
      await new Promise((resolve) => window.addEventListener("go-on", resolve, { once: true }));
      return new Response(this).arrayBuffer();
    };
  });
  await app.page.locator("input[type=file]").setInputFiles([pages, "tests/files/garden.docx"]);
  const status = app.page.getByText("Reading pages.txt");
  await expect(status).toBeVisible();
  await expect(app.page.getByText("and 1 more")).toBeVisible();
  const goOn = () => app.page.evaluate(() => window.dispatchEvent(new Event("go-on")));
  await goOn();
  await expect(app.page.getByText("Reading garden.docx")).toBeVisible();
  await goOn();
  await expect(app.page.getByText(/^Reading/)).toBeHidden();
  await expect(app.entries).toHaveCount(2);
});
