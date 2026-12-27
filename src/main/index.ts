import { appendFileSync, mkdirSync, statSync, truncateSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { performance } from "node:perf_hooks";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  net,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  systemPreferences,
} from "electron";
import { EVENTS, type Request } from "@shared/channels";
import { SEARCH_SERVICES, type SearchService } from "@shared/settings";
import {
  type AppStatus,
  type BrainApi,
  type ExportOptions,
  MAX_DUMP_LENGTH,
  MAX_FILE_BYTES,
  MAX_PIECE_SECONDS,
  type NodeChanges,
  type NodeKind,
  SAMPLE_RATE,
  type SetupState,
  type SpaceId,
} from "@shared/types";
import { makeExtension, type Program, setupFor } from "./apps/connect";
import { Door } from "./apps/door";
import { Reader } from "./apps/reader";
import { Reads } from "./apps/reads";
import appServer from "./apps/server?modulePath";
import { Brain } from "./brain";
import { BrainStore } from "./db";
import { exportGraph } from "./export";
import { Looker } from "./looker";
import { runCommand } from "./make/run";
import { Maker } from "./maker";
import { ChatModel, MeaningModel, SpeechModel } from "./models";
import { openPage } from "./page";
import { readFileInBackground } from "./read-file";
import { SearchKeys } from "./search-keys";
import { SettingsFile } from "./settings";
import { prepare, type SetupPaths } from "./setup";
import { Updates } from "./updates";
import { Visits } from "./visits";
import { openNamed, openWeb, placesIn, searchWith } from "./web";

// Now and then, Node loses this one while it starts, and then cannot load its
// own Request and Response. The window would stay blank until the next launch.
globalThis.performance ??= performance as typeof globalThis.performance;

const APP_ORIGIN = "app://brain";

// Tests use their own data folder, so they never touch real ideas.
if (process.env.BRAIN_DATA_DIR) {
  app.setPath("userData", process.env.BRAIN_DATA_DIR);
  app.setPath("logs", join(process.env.BRAIN_DATA_DIR, "logs"));
  // They also stay out of the keychain, which would ask for a password.
  app.commandLine.appendSwitch("use-mock-keychain");
  app.commandLine.appendSwitch("password-store", "basic");
}

// Tests run without a window on screen, a Dock icon, or taking the keyboard, so
// that the Mac can be used meanwhile.
const HIDDEN = process.env.BRAIN_HIDDEN === "1";
if (HIDDEN) app.setActivationPolicy?.("prohibited");

if (!app.requestSingleInstanceLock()) app.exit();

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let window: BrowserWindow | null = null;
let setup: SetupState = { state: "checking" };

function createLog(): (line: string) => void {
  const folder = app.getPath("logs");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "brain-dump.log");
  try {
    if (statSync(file).size > 2_000_000) truncateSync(file);
  } catch {
    // There is no log yet.
  }
  return (line) => {
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
    if (!app.isPackaged) console.log(line);
  };
}

function setupPaths(): SetupPaths {
  const packaged = app.isPackaged;
  const scripts =
    process.env.BRAIN_SCRIPTS ??
    join(packaged ? process.resourcesPath : app.getAppPath(), "python");
  return {
    scripts,
    environment: packaged ? join(app.getPath("userData"), "python") : join(scripts, ".venv"),
    uv: packaged ? join(process.resourcesPath, "uv") : "uv",
    python: process.env.BRAIN_PYTHON,
    managed: packaged,
  };
}

/**
 * What can run a script as Node.js would. On a Mac, it is a helper inside the
 * app, and not the app itself. An update looks for processes of the app to see
 * whether the new version runs, and this one would look like it.
 */
function nodeProgram(): string {
  const program = app.getPath("exe");
  if (process.platform !== "darwin") return program;
  const name = `${basename(program)} Helper`;
  return join(dirname(program), "../Frameworks", `${name}.app`, "Contents/MacOS", name);
}

/** Where the window's page comes from. During development, that is Vite. */
function pageUrl(): string {
  const devServer = process.env.ELECTRON_RENDERER_URL;
  return !app.isPackaged && devServer ? devServer : `${APP_ORIGIN}/index.html`;
}

function isOurPage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  const ours = new URL(pageUrl());
  return url.protocol === ours.protocol && url.host === ours.host;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

function servePage(): void {
  const root = join(import.meta.dirname, "../renderer");
  protocol.handle("app", async (request) => {
    const { host, pathname } = new URL(request.url);
    const file = join(root, decodeURIComponent(pathname));
    if (host !== "brain" || !file.startsWith(join(root, "/"))) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(await readFile(file), {
      headers: { "Content-Type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" },
    });
  });
}

/** Tries again, because a page that did not load leaves the window blank for good. */
async function loadPage(window: BrowserWindow, log: (line: string) => void): Promise<void> {
  for (let attempt = 1; attempt <= 3 && !window.isDestroyed(); attempt++) {
    try {
      await window.loadURL(pageUrl());
      return;
    } catch (error) {
      log(`[window] attempt ${attempt}: ${String(error)}`);
    }
  }
}

/** The page may use the microphone, and nothing else. */
function limitPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((contents, permission, allow, details) => {
    const audioOnly =
      permission === "media" &&
      "mediaTypes" in details &&
      details.mediaTypes?.every((type) => type === "audio") === true;
    allow(
      isOurPage(contents.getURL()) && (audioOnly || permission === "clipboard-sanitized-write"),
    );
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) => {
    if (!isOurPage(origin)) return false;
    if (permission === "media") return details.mediaType === "audio";
    return permission === "clipboard-sanitized-write";
  });
}

function openInBrowser(url: string): void {
  if (URL.canParse(url) && ["https:", "http:", "mailto:"].includes(new URL(url).protocol)) {
    void shell.openExternal(url);
  }
}

function createWindow(log: (line: string) => void, onClosed: () => void): void {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    show: !HIDDEN,
    title: app.getName(),
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 16, y: 17 },
    // Shown at once, in the page's color. Waiting for "ready-to-show" would hide
    // the window for good if the first drawing never finished.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#17181a" : "#fbfbfc",
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // macOS brings its own. Elsewhere, Chromium would download word lists.
      spellcheck: process.platform === "darwin",
      // Keep recording and streaming at full speed behind other windows.
      backgroundThrottling: false,
      // Without this, a hidden window sometimes stops drawing.
      offscreen: HIDDEN,
    },
  });
  window.on("closed", () => {
    window = null;
    onClosed();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => {
    if (isOurPage(event.url)) return;
    event.preventDefault();
    openInBrowser(event.url);
  });
  void loadPage(window, log);
}

function send(channel: string, value: unknown): void {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

function text(value: unknown, limit = 200): string {
  if (typeof value !== "string" || value.length > limit) throw new Error("Invalid text.");
  return value;
}

function list(value: unknown, limit = 1_000_000): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error("Invalid list.");
  return value;
}

const KINDS: NodeKind[] = ["idea", "question", "todo", "source", "made"];

function nodeChanges(value: unknown): NodeChanges {
  const { kind, title, notes, done, due } = (value ?? {}) as Unvalidated<NodeChanges>;
  const changes: NodeChanges = {};
  if (kind !== undefined) {
    if (!KINDS.includes(kind as NodeKind)) throw new Error("Invalid kind.");
    changes.kind = kind as NodeKind;
  }
  if (title !== undefined) {
    changes.title = text(title).trim();
    if (!changes.title) throw new Error("An idea needs a name.");
  }
  if (notes !== undefined) {
    changes.notes = list(notes, 500).flatMap((note) => {
      const { id, text: words } = (note ?? {}) as Record<string, unknown>;
      const written = text(words, 5000).trim();
      return written ? [{ ...(id !== undefined && { id: text(id) }), text: written }] : [];
    });
  }
  if (done !== undefined) changes.done = done === true;
  if (due !== undefined) {
    if (due !== null && !/^\d{4}-\d\d-\d\d$/.test(text(due))) throw new Error("Invalid date.");
    changes.due = due as string | null;
  }
  return changes;
}

function places(value: unknown): Record<string, [number, number, number]> {
  const found = Object.entries((value ?? {}) as Record<string, unknown>);
  for (const [, place] of found) {
    if (list(place, 3).length !== 3 || !list(place).every(Number.isFinite)) {
      throw new Error("Invalid place.");
    }
  }
  return Object.fromEntries(found) as Record<string, [number, number, number]>;
}

function exportOptions(value: unknown): ExportOptions {
  const { format, originals, nodeIds } = (value ?? {}) as Unvalidated<ExportOptions>;
  return {
    format: format === "json" ? "json" : "markdown",
    originals: originals === true,
    nodeIds: nodeIds === null ? null : list(nodeIds).map((id) => text(id)),
  };
}

/** What the window sends is checked here, so its types are not assumed. */
type Unchecked<Args extends unknown[]> = { [Index in keyof Args]: unknown };

type Unvalidated<T> = { [Key in keyof T]: unknown };

type Handlers = {
  [Name in Request]: (
    ...args: Unchecked<Parameters<BrainApi[Name]>>
  ) => Awaited<ReturnType<BrainApi[Name]>> | ReturnType<BrainApi[Name]>;
};

function main(): void {
  const log = createLog();
  const dataFolder = app.getPath("userData");
  mkdirSync(dataFolder, { recursive: true });
  const store = new BrainStore(join(dataFolder, "ideas.db"));

  const settings = new SettingsFile(join(dataFolder, "settings.json"), log);
  // Also decides the look of menus.
  nativeTheme.themeSource = settings.current.mode;

  const status = (): AppStatus => ({
    setup,
    chat: chat.state,
    speech: speech.state,
    meaning: meaning.state,
  });
  const statusChanged = () => send(EVENTS.status, status());
  const chat = new ChatModel(statusChanged, log);
  const speech = new SpeechModel(statusChanged, log);
  const meaning = new MeaningModel(() => {
    statusChanged();
    if (meaning.state.state === "ready") void brain.catchUp();
  }, log);
  const graphChanged = (spaceId: SpaceId) => send(EVENTS.graph, spaceId);
  const spacesChanged = () => send(EVENTS.spaces, store.listSpaces());
  const brain = new Brain(
    store,
    {
      chat: (signal) => chat.server(signal),
      meaning: (texts, as) => meaning.read(texts, as),
      meaningReady: () => meaning.state.state === "ready",
    },
    {
      onEntry: (entry) => send(EVENTS.entry, entry),
      onGraph: graphChanged,
      onSorted: (entry) => {
        looker.sorted(entry);
        maker.sorted(entry);
      },
      log,
    },
  );

  const searchPlaces = placesIn(process.env.BRAIN_WEBSITE);
  if (process.env.BRAIN_DATA_DIR && process.platform === "linux") {
    safeStorage.setUsePlainTextEncryption(true);
  }
  const keys = new SearchKeys(join(dataFolder, "search-keys.json"), safeStorage, log);
  const search = (
    service: SearchService,
    key: string | null,
    words: string,
    signal: AbortSignal,
  ) => {
    const fetch = (url: string, init: RequestInit) => net.fetch(url, init);
    return searchWith(service, words, { key, fetch, places: searchPlaces, signal });
  };
  const byItself = process.env.BRAIN_BY_ITSELF !== "0";
  const looker = new Looker({
    byItself,
    store,
    model: (signal) => brain.asked(signal),
    web: (signal) => {
      const { searchService } = settings.current;
      const find = (words: string) => search(searchService, keys.get(searchService), words, signal);
      return openWeb(find, searchPlaces, signal);
    },
    onLooking: (spaceId) => {
      send(EVENTS.looking, spaceId);
      // It may wait for what was found.
      maker.start();
    },
    onGraph: graphChanged,
    log,
  });
  const { python = "", environment } = setupPaths();
  const maker = new Maker({
    byItself,
    store,
    folder: join(dataFolder, "made"),
    model: (signal) => brain.maker(signal),
    waitsForLooks: () => !looker.isStuck,
    home: process.env.BRAIN_HOME ?? homedir(),
    run: (command, folder, internet, signal) =>
      runCommand(command, folder, {
        signal,
        internet,
        python: python || join(environment, "bin", "python"),
        // The app is for the Mac. Elsewhere, only its tests run.
        unprotected: process.platform !== "darwin" && !!process.env.BRAIN_DATA_DIR,
      }),
    open: async (address, signal) => (await openNamed(address, searchPlaces, signal))?.text ?? "",
    toTrash: (path) => shell.trashItem(path),
    onMaking: (spaceId) => send(EVENTS.making, spaceId),
    onGraph: graphChanged,
    log,
  });
  const visits = new Visits(store, () => send(EVENTS.back, null));
  const searchService = (name: unknown): SearchService => {
    if (!Object.hasOwn(SEARCH_SERVICES, text(name))) throw new Error("Invalid search service.");
    return name as SearchService;
  };

  let preparing = false;
  const startModels = async () => {
    if (preparing) return;
    preparing = true;
    const setSetup = (state: SetupState) => {
      setup = state;
      statusChanged();
    };
    try {
      setSetup({ state: "checking" });
      const python = await prepare(setupPaths(), setSetup, log);
      setSetup({ state: "done" });
      // One after the other, so that their loading peaks do not add up.
      speech.start(python);
      await speech.ready().catch(() => {});
      meaning.start(python);
      await meaning.ready().catch(() => {});
      chat.start(python);
    } catch (error) {
      log(`[setup] ${String(error)}`);
      setSetup({ state: "error", message: (error as Error).message });
    } finally {
      preparing = false;
    }
  };

  const { BRAIN_RELEASES: releases } = process.env;
  const updates = new Updates({
    version: app.getVersion(),
    program: app.getPath("exe"),
    packaged: app.isPackaged,
    folder: join(dataFolder, "updates"),
    releases,
    off: app.isPackaged || releases ? null : "Only the installed app can update.",
    isBusy: () => preparing || brain.busy || speech.busy,
    onChange: (update) => send(EVENTS.update, update),
    quit: () => app.quit(),
    log,
  });

  /** Null stands for the overall graph. */
  const space = (id: unknown): SpaceId => {
    if (id === null) return null;
    if (!store.getSpace(text(id))) throw new Error("That space no longer exists.");
    return id as string;
  };
  const spaceName = (id: SpaceId) => (id === null ? "Overall" : store.getSpace(id)!.name);
  const preview = async (spaceId: unknown, options: unknown) => {
    const id = space(spaceId);
    return exportGraph(
      spaceName(id),
      await brain.graph(id),
      (nodeId) => store.getPassages(nodeId),
      exportOptions(options),
    );
  };
  const reads = new Reads(
    join(dataFolder, "app-reads.json"),
    () => send(EVENTS.appReads, null),
    log,
  );
  const spacesForApps = () => {
    const all: SpaceId[] = [null, ...store.listSpaces().map(({ id }) => id)];
    return all
      .filter((id) => settings.current.spacesForApps.includes(id ?? ""))
      .map((id) => ({ id, name: spaceName(id) }));
  };
  const reader = new Reader({
    spaces: spacesForApps,
    graph: (spaceId) => brain.graph(spaceId),
    find: (words, spaceId, limit) => brain.find(words, spaceId, limit),
    nodes: (ids) => store.getNodes(ids),
    passages: (nodeId) => store.getPassages(nodeId),
    isFromElsewhere: (nodeId) => store.isFromElsewhere(nodeId),
    record: (read) => reads.add(read),
  });
  const door = new Door(join(dataFolder, "apps.sock"), (request) => reader.answer(request), log);
  const letAppsIn = () => door.set(spacesForApps().length > 0);
  const program = (): Program => ({
    node: nodeProgram(),
    script: appServer,
    address: door.address,
    version: app.getVersion(),
  });
  const handlers: Handlers = {
    getSettings: () => settings.current,
    changeSettings: (changes) => {
      const before = settings.current.searchService;
      nativeTheme.themeSource = settings.change(changes).mode;
      letAppsIn();
      // The other one may not refuse.
      if (settings.current.searchService !== before) looker.start();
    },
    getStatus: () => {
      // The window works, so an update that was just installed can stay.
      updates.started(() => settings.current.checkUpdates);
      return status();
    },
    retrySetup: startModels,

    listSpaces: () => store.listSpaces(),
    createSpace: (name) => {
      const created = store.createSpace(text(name, 100).trim() || "New space");
      spacesChanged();
      return created;
    },
    renameSpace: (id, name) => {
      const wanted = text(name, 100).trim();
      if (!wanted) return;
      store.renameSpace(text(id), wanted);
      spacesChanged();
    },
    deleteSpace: (id) => {
      store.deleteSpace(text(id));
      letAppsIn();
      spacesChanged();
      graphChanged(null);
    },

    getGraph: (spaceId) => brain.graph(space(spaceId)),
    updateNode: (id, changes) => brain.updateNode(text(id), nodeChanges(changes)),
    deleteNode: (id) => {
      const node = store.getNode(text(id));
      if (!node) return;
      store.deleteNode(node.id);
      graphChanged(node.spaceId);
    },
    addEdge: (a, b, reason) => {
      const node = store.getNode(text(a));
      if (!node || !store.addEdge(node.id, text(b), text(reason).trim())) {
        throw new Error("These two can’t be linked.");
      }
      graphChanged(node.spaceId);
    },
    deleteEdge: (id) => {
      const spaceId = store.deleteEdge(text(id));
      if (spaceId !== undefined) graphChanged(spaceId);
    },
    moveNodes: (ids, spaceId) => {
      const to = space(spaceId);
      const chosen = list(ids).map((id) => text(id));
      const { left, ...moved } = store.moveNodes(chosen, to);
      for (const changed of new Set([...left, to])) graphChanged(changed);
      void brain.linkMoved(chosen);
      return moved;
    },
    undoMove: (id) => {
      for (const changed of store.undoMove(text(id))) graphChanged(changed);
    },
    countDue: (day) => store.countDue(text(day)),
    savePlaces: (found) => store.savePlaces(places(found)),
    getPassages: (nodeId) => store.getPassages(text(nodeId)),

    listEntries: (spaceId) => store.listEntries(space(spaceId)),
    addDump: (spaceId, words, from) => {
      // The limit itself is explained by the brain, in words.
      const all = text(words, MAX_DUMP_LENGTH * 100);
      if (from === undefined) return brain.addDump(space(spaceId), all);
      const { title, address } = from as Record<string, unknown>;
      return brain.addDump(
        space(spaceId),
        all,
        text(title, 1000).slice(0, 200),
        text(address, 10_000),
      );
    },
    openPage: (address) => openPage(text(address, 10_000)),
    addFile: async (spaceId, name, bytes, address) => {
      const fileName = text(name, 300);
      if (!(bytes instanceof Uint8Array)) throw new Error("Invalid file.");
      if (bytes.length > MAX_FILE_BYTES) throw new Error(`“${fileName}” is larger than 20 MB.`);
      const content = await readFileInBackground(fileName, bytes);
      // Checked after reading, because the space may be gone by then.
      return brain.addDump(
        space(spaceId),
        content,
        fileName,
        address === undefined ? null : text(address, 10_000),
      );
    },
    ask: (spaceId, question) => brain.ask(space(spaceId), text(question, 5000)),
    stopEntry: (id) => brain.stop(text(id)),
    retryEntry: (id) => brain.retry(text(id)),
    undoDump: (id) => brain.undo(text(id)),

    getLooking: (spaceId) => looker.state(space(spaceId)),
    setLookAlone: (spaceId, on) => looker.setAlone(space(spaceId), on === true),
    lookInto: (nodeId) => looker.look(text(nodeId)),
    stopLook: (id) => looker.stop(text(id)),
    undoLook: (id) => looker.undo(text(id)),
    deleteFinding: (id) => looker.deleteFinding(text(id)),
    getMaking: (spaceId) => maker.state(space(spaceId)),
    setMaking: (spaceId, changes) => {
      const { alone, auto } = (changes ?? {}) as Record<string, unknown>;
      maker.set(space(spaceId), {
        ...(typeof alone === "boolean" && { alone }),
        ...(typeof auto === "boolean" && { auto }),
      });
    },
    makeFor: (nodeId, wish) => maker.make(text(nodeId), text(wish, 1000)),
    answerJob: (id, allow) => maker.answer(text(id), allow === true),
    stopJob: (id) => maker.stop(text(id)),
    undoJob: (id) => maker.undo(text(id)),
    putFilesBack: (id) => maker.putBack(text(id)),
    showFiles: (id) => {
      // Only of a job that there is, so that the window cannot open other folders.
      const job = store.getJob(text(id));
      if (job) void shell.openPath(maker.folderOf(job.id));
    },
    hasSearchKey: (service) => keys.has(searchService(service)),
    saveSearchKey: async (name, key) => {
      const service = searchService(name);
      const wanted = key === null ? null : text(key, 500).trim();
      if (wanted === "") throw new Error("There is no key.");
      // Any words will do. These say nothing about the person.
      if (wanted) await search(service, wanted, "weather", new AbortController().signal);
      keys.set(service, wanted);
      looker.start();
    },

    search: (words, where) => {
      const { spaceId } = (where ?? {}) as Record<string, unknown>;
      return brain.search(text(words, 500), where === null ? null : { spaceId: space(spaceId) });
    },

    getSinceLast: () => visits.news(),
    listAppReads: () => reads.list(),
    clearAppReads: () => reads.clear(),
    getAppSetup: () => setupFor(program()),
    addToClaude: async () => {
      const file = await makeExtension(program(), join(dataFolder, "extension"));
      const problem = await shell.openPath(file);
      if (problem) {
        log(`[apps] ${problem}`);
        throw new Error("The Claude app did not open. Is it installed on this Mac?");
      }
    },

    previewExport: preview,
    saveExport: async (spaceId, options) => {
      const { text: content, fileName } = await preview(spaceId, options);
      const { filePath } = await dialog.showSaveDialog(window!, {
        defaultPath: join(app.getPath("documents"), fileName.replaceAll(/[/:]/g, "-")),
      });
      if (!filePath) return false;
      await writeFile(filePath, content);
      return true;
    },

    askForMicrophone: () =>
      process.platform === "darwin" ? systemPreferences.askForMediaAccess("microphone") : true,
    openMicrophoneSettings: () =>
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
      ),
    transcribe: (samples) => {
      const limit = (MAX_PIECE_SECONDS + 5) * SAMPLE_RATE;
      if (!(samples instanceof Float32Array) || samples.length > limit) {
        throw new Error("Invalid recording.");
      }
      return speech.transcribe(samples);
    },

    getUpdate: () => updates.current,
    checkForUpdate: () => updates.check(),
    installUpdate: () => updates.install(),
    cancelUpdate: () => updates.cancel(),
    holdUpdate: (hold) => updates.hold(hold === true),
  };
  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(name, (event, ...args: unknown[]) => {
      if (!isOurPage(event.senderFrame?.url ?? "")) throw new Error("Not allowed.");
      return (handler as (...values: unknown[]) => unknown)(...args);
    });
  }

  servePage();
  limitPermissions();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: "appMenu",
        submenu: [
          { role: "about" },
          {
            label: "Check for Updates…",
            click: () => {
              send(EVENTS.openSettings, null);
              void updates.check();
            },
          },
          { type: "separator" },
          { label: "Settings…", click: () => send(EVENTS.openSettings, null) },
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          ...(app.isPackaged ? [] : ([{ role: "reload" }, { role: "toggleDevTools" }] as const)),
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
  // What the window was holding on to is gone with it.
  const openWindow = () => {
    visits.arrive();
    createWindow(log, () => {
      updates.hold(false);
      visits.leave();
    });
    window!.on("focus", () => visits.arrive());
    window!.on("blur", () => visits.leave());
  };
  openWindow();
  brain.start();
  letAppsIn();
  looker.start();
  maker.start();
  void startModels();

  // A Mac can go to sleep, or be locked, with the window still in front.
  const leave = () => visits.leave();
  const comeBack = () => {
    if (window?.isFocused()) visits.arrive();
  };
  powerMonitor.on("suspend", leave);
  powerMonitor.on("lock-screen", leave);
  powerMonitor.on("resume", comeBack);
  powerMonitor.on("unlock-screen", comeBack);

  app.on("activate", () => {
    if (!window) openWindow();
  });
  app.on("second-instance", () => {
    window?.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => {
    visits.close();
    updates.close();
    door.close();
    looker.close();
    maker.close();
    brain.close();
    chat.stop();
    speech.stop();
    meaning.stop();
    store.close();
  });
}

void app.whenReady().then(main);
