import { dayOf } from "@shared/days";
import {
  type AppStatus,
  type AppUpdate,
  type BrainApi,
  type Entry,
  type EntryKind,
  type Graph,
  type GraphNode,
  type Looking,
  type Making,
  MAX_FILE_BYTES,
  type SinceLast,
  type Space,
  type SpaceId,
} from "@shared/types";
import { create } from "zustand";
import { readPage, webAddress } from "./chat/page";
import { showError } from "./errors";
import { useSettings } from "./settings";

declare global {
  interface Window {
    brain: BrainApi;
  }
}

const api = window.brain;
const LAST_SPACE = "space";
const SIDEBAR = "sidebar";

export type View = "graph" | "list";

interface State {
  status: AppStatus;
  spaces: Space[];
  /** The open space, or null for the overall graph. */
  spaceId: SpaceId;
  graph: Graph;
  /** What was put into the open space, oldest first. */
  entries: Entry[];
  /** What the app looks up on the web in the open space. */
  looking: Looking;
  /** The list of everything that was looked up. */
  looksOpen: boolean;
  /** What the app makes in the open space. */
  making: Making;
  /** The list of everything that was made. */
  jobsOpen: boolean;
  /** What the text box does. */
  mode: EntryKind;
  /** What was typed but not sent, by space. Under "" for the overall graph. */
  drafts: Record<string, string>;
  /** Files that were added, and are not in the history yet. */
  reading: { name: string; spaceId: SpaceId }[];
  view: View;
  /** The idea whose panel is open. */
  nodeId: string | null;
  /** Ideas that a question found, best first. The graph lights them up. */
  lit: string[];
  sidebarOpen: boolean;
  searchOpen: boolean;
  exportOpen: boolean;
  /** Only these ideas are exported, or null for all of them. */
  exportIds: string[] | null;
  /** The space whose name is being typed in the sidebar. */
  renaming: string | null;
  /** How many todos are due by today, by space. Under "" for the overall graph. */
  due: Record<string, number>;
  /** Settings cover everything beside the sidebar, which comes back afterwards. */
  settingsOpen: boolean;
  /** What is new since the user was last here, or null if they were not away. */
  news: SinceLast | null;
  /** The page about it, in place of the graph. */
  newsOpen: boolean;
  /** Null until the window has asked. */
  update: AppUpdate | null;
}

export const useStore = create<State>(() => ({
  status: {
    setup: { state: "checking" },
    chat: { state: "starting" },
    speech: { state: "starting" },
    meaning: { state: "starting" },
  },
  spaces: [],
  spaceId: null,
  graph: { nodes: [], edges: [], topics: [] },
  entries: [],
  looking: { alone: true, looks: [], problem: null },
  looksOpen: false,
  making: { alone: true, auto: true, jobs: [] },
  jobsOpen: false,
  mode: "dump",
  drafts: {},
  reading: [],
  view: "graph",
  nodeId: null,
  lit: [],
  sidebarOpen: localStorage.getItem(SIDEBAR) !== "closed",
  searchOpen: false,
  exportOpen: false,
  exportIds: null,
  renaming: null,
  due: {},
  settingsOpen: false,
  news: null,
  newsOpen: false,
  update: null,
}));

const { getState: get, setState: set } = useStore;

/** Has to finish before the first drawing. */
export async function connect(): Promise<void> {
  api.onStatus((status) => set({ status }));
  api.onSpaces((spaces) => {
    set({ spaces });
    loadDue().catch(showError);
    const { spaceId } = get();
    if (spaceId && !spaces.some(({ id }) => id === spaceId)) openSpace(null).catch(showError);
  });
  api.onGraph((spaceId) => {
    loadDue().catch(showError);
    loadNews().catch(showError);
    if (spaceId !== get().spaceId) return;
    refreshGraph().catch(showError);
    // An idea takes what was looked up for it along to another space.
    loadLooking(spaceId).catch(showError);
    loadMaking(spaceId).catch(showError);
  });
  api.onLooking((spaceId) => {
    if (spaceId === get().spaceId) loadLooking(spaceId).catch(showError);
  });
  api.onMaking((spaceId) => {
    loadNews().catch(showError);
    if (spaceId === get().spaceId) loadMaking(spaceId).catch(showError);
  });
  api.onEntry(entryChanged);
  api.onBack(() => void loadNews().catch(showError));
  // It may be another day by now.
  window.addEventListener("focus", () => void loadDue().catch(showError));
  api.onOpenSettings(() => setSettingsOpen(true));
  api.onUpdate((update) => set({ update }));
  const [status, spaces, update] = await Promise.all([
    api.getStatus(),
    api.listSpaces(),
    api.getUpdate(),
  ]);
  set({ status, spaces, update });
  const last = localStorage.getItem(LAST_SPACE);
  await Promise.all([openSpace(spaces.some(({ id }) => id === last) ? last : null), loadDue()]);
  connected = true;
  await loadNews();
}

// ── since the last visit ──────────────────────────────

/** Whether there is anything to show. */
export const hasNews = (news: SinceLast | null): boolean =>
  !!news && [news.asking, news.made, news.found, news.back].some((part) => part.length > 0);

/** Until then, a space is about to open, which would close the page. */
let connected = false;

async function loadNews(): Promise<void> {
  if (!connected) return;
  const news = await api.getSinceLast();
  // It opens by itself once for each time that the user comes back.
  const opens = !!news?.isNew && useSettings.getState().showNews;
  set(({ newsOpen }) => ({ news, newsOpen: (newsOpen || opens) && hasNews(news) }));
}

export const setNewsOpen = (newsOpen: boolean): void =>
  set({ newsOpen, ...(newsOpen && { settingsOpen: false }) });

/** From the page to one of its ideas, with the recent one that it fits beside it. */
export async function goToNews(node: GraphNode, beside?: GraphNode): Promise<void> {
  await goToNode(node);
  if (beside) lightUp([node.id, beside.id]);
}

// ── spaces ────────────────────────────────────────────

export async function openSpace(spaceId: SpaceId): Promise<void> {
  const [graph, entries, looking, making] = await Promise.all([
    api.getGraph(spaceId),
    api.listEntries(spaceId),
    api.getLooking(spaceId),
    api.getMaking(spaceId),
  ]);
  localStorage.setItem(LAST_SPACE, spaceId ?? "");
  const nodeId = null;
  set({ spaceId, graph, entries, looking, making, nodeId, lit: [] });
  set({ settingsOpen: false, exportOpen: false, looksOpen: false, jobsOpen: false });
  set({ newsOpen: false });
}

async function loadMaking(spaceId: SpaceId): Promise<void> {
  const making = await api.getMaking(spaceId);
  if (get().spaceId === spaceId) set({ making });
}

async function loadLooking(spaceId: SpaceId): Promise<void> {
  const looking = await api.getLooking(spaceId);
  if (get().spaceId === spaceId) set({ looking });
}

export async function createSpace(name = "New space"): Promise<Space> {
  const space = await api.createSpace(name);
  await openSpace(space.id);
  // Its name is typed in the sidebar.
  setSidebarOpen(true);
  setRenaming(space.id);
  return space;
}

export const setRenaming = (renaming: string | null): void => set({ renaming });

/** Its ideas and dumps go to the overall graph. */
export async function deleteSpace(id: string): Promise<void> {
  await api.deleteSpace(id);
  if (get().spaceId === null) set({ entries: await api.listEntries(null) });
}

async function loadDue(): Promise<void> {
  const counts = await api.countDue(dayOf(new Date()));
  set({ due: Object.fromEntries(counts.map(({ spaceId, count }) => [spaceId ?? "", count])) });
}

export const useSpace = (): Space | null =>
  useStore(({ spaces, spaceId }) => spaces.find(({ id }) => id === spaceId) ?? null);

// ── the graph ─────────────────────────────────────────

let refreshing = false;
let refreshAgain = false;

/**
 * Many changes can come at once, such as when topics get their names. A large
 * graph takes a while to load, so all that come meanwhile are loaded together.
 */
async function refreshGraph(): Promise<void> {
  refreshAgain = true;
  if (refreshing) return;
  refreshing = true;
  try {
    while (refreshAgain) {
      refreshAgain = false;
      await loadGraph(get().spaceId);
    }
  } finally {
    refreshing = false;
  }
}

async function loadGraph(spaceId: SpaceId): Promise<void> {
  const graph = await api.getGraph(spaceId);
  if (get().spaceId !== spaceId) return;
  const ids = new Set(graph.nodes.map(({ id }) => id));
  const has = (id: string) => ids.has(id);
  set(({ nodeId, lit }) => ({
    graph,
    nodeId: nodeId && has(nodeId) ? nodeId : null,
    lit: lit.filter(has),
  }));
}

export function openNode(nodeId: string | null): void {
  set({ nodeId, newsOpen: false });
}

/** Go to an idea that may be in another space. */
export async function goToNode({ id, spaceId }: GraphNode): Promise<void> {
  if (spaceId !== get().spaceId) await openSpace(spaceId);
  set({ nodeId: id, settingsOpen: false, newsOpen: false });
}

export function lightUp(lit: string[]): void {
  set({ lit });
}

/** Remember where ideas came to rest in the 3D view. */
export async function savePlaces(places: Record<string, [number, number, number]>): Promise<void> {
  const withPlace = (node: GraphNode) =>
    places[node.id] ? { ...node, place: places[node.id]! } : node;
  // The main process sends no event for this, because nothing else shows it.
  set(({ graph }) => ({ graph: { ...graph, nodes: graph.nodes.map(withPlace) } }));
  await api.savePlaces(places);
}

export function setView(view: View): void {
  set({ view, settingsOpen: false, newsOpen: false });
}

// ── dumps and questions ───────────────────────────────

function entryChanged(entry: Entry): void {
  const { entries, spaceId } = get();
  const index = entries.findIndex(({ id }) => id === entry.id);
  if (entry.spaceId !== spaceId) {
    if (index >= 0) set({ entries: entries.toSpliced(index, 1) });
    return;
  }
  const before = entries[index];
  set({ entries: before ? entries.with(index, entry) : [...entries, entry] });
  if (entry.found.length && before?.found.length !== entry.found.length) lightUp(entry.found);
}

export function setMode(mode: EntryKind): void {
  set({ mode });
}

/** Does with a text what the switch under the text box says. */
export async function send(text: string): Promise<void> {
  const { mode, spaceId } = get();
  // What comes of it appears in the graph.
  set({ newsOpen: false });
  const address = mode === "dump" ? webAddress(text) : null;
  await (address
    ? addPage(spaceId, address)
    : mode === "dump"
      ? api.addDump(spaceId, text)
      : api.ask(spaceId, text));
}

/** Its ideas go into the graph, as those of a file do. */
async function addPage(spaceId: SpaceId, address: string): Promise<void> {
  const { hostname } = new URL(address);
  const waiting = { name: hostname, spaceId };
  set(({ reading }) => ({ reading: [...reading, waiting] }));
  try {
    const page = await api.openPage(address);
    if ("bytes" in page) {
      await api.addFile(spaceId, page.fileName, page.bytes, address);
      return;
    }
    const { title, text } = readPage(page.html);
    if (!text) throw new Error(`The app finds no text on this page from “${hostname}”.`);
    await api.addDump(spaceId, text, { title: title || hostname, address });
  } finally {
    set(({ reading }) => ({ reading: reading.filter((one) => one !== waiting) }));
  }
}

export async function addFiles(files: File[]): Promise<void> {
  set({ newsOpen: false });
  const { spaceId } = get();
  const added = files.map((file) => ({ file, waiting: { name: file.name, spaceId } }));
  set(({ reading }) => ({ reading: [...reading, ...added.map(({ waiting }) => waiting)] }));
  for (const { file, waiting } of added) {
    try {
      // Asked before reading it, because a film would fill the memory.
      if (file.size > MAX_FILE_BYTES) throw new Error(`“${file.name}” is larger than 20 MB.`);
      await api.addFile(spaceId, file.name, new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      showError(error);
    } finally {
      set(({ reading }) => ({ reading: reading.filter((one) => one !== waiting) }));
    }
  }
}

export const getDraft = (spaceId: SpaceId): string => get().drafts[spaceId ?? ""] ?? "";

export function saveDraft(spaceId: SpaceId, text: string): void {
  set(({ drafts }) => ({ drafts: { ...drafts, [spaceId ?? ""]: text } }));
}

// ── what is open ──────────────────────────────────────

export function setSidebarOpen(sidebarOpen: boolean): void {
  localStorage.setItem(SIDEBAR, sidebarOpen ? "open" : "closed");
  set({ sidebarOpen });
}

export const setSearchOpen = (searchOpen: boolean): void => set({ searchOpen });
export const setExportOpen = (exportOpen: boolean): void => set({ exportOpen, exportIds: null });
export const setJobsOpen = (jobsOpen: boolean): void => set({ jobsOpen });
export const setLooksOpen = (looksOpen: boolean): void => set({ looksOpen });
export const exportIdeas = (exportIds: string[]): void => set({ exportOpen: true, exportIds });
export const setSettingsOpen = (settingsOpen: boolean): void => set({ settingsOpen });
