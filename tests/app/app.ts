import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  test as base,
  _electron as electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { Graph, SpaceId } from "../../src/shared/types";

export { expect } from "@playwright/test";

const PRETEND_MODELS = {
  BRAIN_SCRIPTS: resolve("tests/fakes"),
  BRAIN_PYTHON: "python3",
};

/** One copy of the app, with its own data folder. */
export class App {
  electron!: ElectronApplication;
  page!: Page;
  /** What went wrong inside the window. A test fails if there is anything. */
  readonly problems: string[] = [];

  constructor(readonly dataFolder: string) {}

  /**
   * Uses the pretend models unless told otherwise. "program" is a finished app
   * to open, in place of the one in out/.
   */
  async open(env: Record<string, string> = {}, program?: string): Promise<void> {
    this.electron = await electron.launch({
      executablePath: program,
      args: [
        ...(program ? [] : [resolve(".")]),
        // Plays a beep into the microphone.
        "--use-fake-device-for-media-stream",
        // For containers, which often run as root and have no graphics card.
        // Chromium's sandbox refuses to run as root. WebGL is drawn by the
        // processor there.
        ...(process.platform === "linux"
          ? ["--no-sandbox", "--disable-gpu", "--enable-unsafe-swiftshader"]
          : []),
      ],
      env: {
        ...(process.env as Record<string, string>),
        ...PRETEND_MODELS,
        // Only tests about it let the app go to the web by itself.
        BRAIN_BY_ITSELF: "0",
        // Nor may it look through the files of whoever runs the tests.
        BRAIN_HOME: join(this.dataFolder, "home"),
        BRAIN_DATA_DIR: this.dataFolder,
        // To watch a test, run it with BRAIN_HIDDEN=0.
        BRAIN_HIDDEN: process.env.BRAIN_HIDDEN ?? "1",
        ...env,
      },
    });
    // macOS would ask a person for permission here.
    await this.electron.evaluate(({ systemPreferences }) => {
      systemPreferences.askForMediaAccess = () => Promise.resolve(true);
    });
    this.page = await this.electron.firstWindow();
    this.page.on("pageerror", (error) => this.problems.push(error.stack ?? String(error)));
    this.page.on("console", (message) => {
      if (message.type() === "error") this.problems.push(message.text());
    });
    await this.page.getByRole("main").waitFor();
  }

  async close(): Promise<void> {
    await this.electron.close();
  }

  // ── what is on screen ───────────────────────────────

  get textBox(): Locator {
    return this.page.getByRole("textbox", { name: /^(Brain dump|Question)$/ });
  }

  get microphone(): Locator {
    return this.page.getByRole("button", { name: /Record your voice|Stop recording/ });
  }

  /** What was put into the open space, oldest first. */
  get entries(): Locator {
    return this.page.getByRole("list", { name: "History" }).locator("[data-entry]");
  }

  /** The ideas in the graph, as the keyboard and a screen reader get to them. */
  get nodes(): Locator {
    return this.page.getByRole("list", { name: "Graph" }).getByRole("button");
  }

  node(title: string): Locator {
    return this.page
      .getByRole("list", { name: "Graph" })
      .getByRole("button", { name: title, exact: true });
  }

  /** The panel of the open idea. */
  get panel(): Locator {
    return this.page.getByRole("complementary");
  }

  space(name: string): Locator {
    return this.page
      .getByRole("navigation", { name: "Spaces" })
      .getByRole("button")
      .filter({ hasText: name });
  }

  // ── what a person does ──────────────────────────────

  /** Switch something on or off that the app does with new ideas by itself. */
  async byItself(what: "Look things up" | "Make things" | "Auto" | "Ask"): Promise<void> {
    await this.page.getByRole("button", { name: /^By itself/ }).click();
    const role = what === "Auto" || what === "Ask" ? "radio" : "switch";
    const popup = this.page.getByRole("dialog", { name: "With new ideas in this space" });
    await popup.getByRole(role, { name: what }).click();
    await this.page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
  }

  async choose(mode: "Dump" | "Ask"): Promise<void> {
    await this.page.getByRole("radio", { name: mode }).click();
  }

  /** Type something and send it, without waiting for what comes of it. */
  async send(text: string): Promise<void> {
    await this.textBox.fill(text);
    await this.textBox.press("Enter");
    await expect(this.textBox).toHaveValue("");
  }

  /** Send a dump, and wait until its ideas are in the graph. */
  async dump(text: string, options: { timeout?: number } = {}): Promise<void> {
    const before = await this.entries.count();
    await this.choose("Dump");
    await this.send(text);
    await expect(this.entries).toHaveCount(before + 1);
    await expect(this.entries.last()).toHaveAttribute("data-entry", "done", options);
  }

  async ask(question: string): Promise<void> {
    const before = await this.entries.count();
    await this.choose("Ask");
    await this.send(question);
    await expect(this.entries).toHaveCount(before + 1);
    await expect(this.entries.last()).toHaveAttribute("data-entry", "done");
  }

  /** Make a space and open it. */
  async newSpace(name: string): Promise<void> {
    await this.page.getByRole("button", { name: "New space" }).click();
    await this.page.getByRole("textbox", { name: "Name of the space" }).fill(name);
    await this.page.keyboard.press("Enter");
    await expect(this.space(name)).toHaveAttribute("aria-current", "page");
  }

  /** Switch from the graph to the list. */
  async openList(): Promise<Locator> {
    await this.page.getByRole("radio", { name: "List" }).click();
    return this.page.getByRole("region", { name: "List" });
  }

  // ── what is behind it ───────────────────────────────

  graph(spaceId: SpaceId = null): Promise<Graph> {
    return this.page.evaluate((id) => window.brain.getGraph(id), spaceId);
  }

  /** The links as "one - other", by title and sorted. */
  async links(spaceId: SpaceId = null): Promise<string[]> {
    const { nodes, edges } = await this.graph(spaceId);
    const title = (id: string) => nodes.find((node) => node.id === id)!.title;
    return edges.map(({ a, b }) => [title(a), title(b)].sort().join(" - ")).sort();
  }

  /** Make the microphone play this recording from the moment it opens. */
  async hear(wav: Buffer): Promise<void> {
    await this.page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
      const context = new AudioContext();
      const buffer = await context.decodeAudioData(bytes.buffer);
      navigator.mediaDevices.getUserMedia = () => {
        const microphone = context.createMediaStreamDestination();
        const recording = new AudioBufferSourceNode(context, { buffer });
        recording.connect(microphone);
        recording.start();
        return Promise.resolve(microphone.stream);
      };
    }, wav.toString("base64"));
  }

  /** Keep what helps to find out why a test failed. */
  async explain(info: TestInfo): Promise<void> {
    const picture = await this.page?.screenshot({ timeout: 5000 }).catch(() => null);
    if (picture) await info.attach("window", { body: picture, contentType: "image/png" });
    const logs = await this.electron?.evaluate(({ app }) => app.getPath("logs")).catch(() => null);
    const log = logs && (await readFile(join(logs, "brain-dump.log"), "utf8").catch(() => null));
    if (log) await info.attach("log", { body: log.slice(-20_000), contentType: "text/plain" });
  }
}

export const test = base.extend<{ app: App }>({
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, provide, info) => {
    const folder = await mkdtemp(join(tmpdir(), "brain-dump-test-"));
    const app = new App(folder);
    await provide(app);
    if (info.status !== info.expectedStatus) await app.explain(info);
    await app.close().catch(() => {});
    // More than once, because a program that was just stopped may still have written something.
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    expect(app.problems, "errors inside the window").toEqual([]);
  },
});
