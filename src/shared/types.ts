import type { SearchService, Settings } from "./settings";

/** "made" is something that the app made for another idea. */
export type NodeKind = "idea" | "question" | "todo" | "source" | "made";

/** Where an idea lives. Null stands for the overall graph. */
export type SpaceId = string | null;

export interface Space {
  id: string;
  name: string;
  createdAt: number;
}

export type EntryKind = "dump" | "question";

/** Undone only applies to a dump whose ideas were taken out again. */
export type EntryStatus = "waiting" | "working" | "done" | "stopped" | "error" | "undone";

/** Something put into a space: a brain dump, or a question about its ideas. */
export interface Entry {
  id: string;
  spaceId: SpaceId;
  kind: EntryKind;
  /** Word for word. It is never changed. */
  text: string;
  /** Of the file or page it came from, or null if it was typed or spoken. */
  source: string | null;
  /** Of the web page it came from. */
  address: string | null;
  status: EntryStatus;
  /** For a dump that is done. */
  result: DumpResult | null;
  /** For a question. It can name ideas as [1], by their place in `found`. */
  answer: string;
  /** For a question, the ideas that were found, best first. */
  found: string[];
  error: string | null;
  createdAt: number;
}

/** A bullet point inside a node. */
export interface Note {
  id: string;
  text: string;
}

/** Something that the app found on the web for an idea. */
export interface Finding {
  id: string;
  text: string;
  /** What it was made from, word for word. */
  sentence: string;
  /** Of the page. */
  title: string;
  address: string;
}

export type LookStatus = "waiting" | "working" | "done" | "stopped" | "undone" | "error";

/** One time that the app looked something up for an idea. */
export interface Look {
  id: string;
  /** Null if the idea is gone. */
  nodeId: string | null;
  /** Of the idea, as it was then. */
  title: string;
  status: LookStatus;
  /** The app began it, and not the user. */
  alone: boolean;
  /** Everything that went to the search service. */
  searches: string[];
  /** The pages that were read. */
  pages: PageLink[];
  /** How many findings it added, also if the user took some out since. */
  found: number;
  error: string | null;
  createdAt: number;
}

/** What the app looks up in a space. */
export interface Looking {
  /** It looks into new ideas by itself. */
  alone: boolean;
  /** The newest first. */
  looks: Look[];
  /** Why it has to wait, such as a search service that refuses. */
  problem: string | null;
}

/** Why the app wants to be asked before it runs a command. */
export interface Flag {
  /** Unknown means that the app cannot tell what it does. A leak would send the user's files away. */
  kind: "destructive" | "leak" | "unknown";
  reason: string;
}

/** One thing that was done while something was made. */
export type JobStep =
  /** How to work it out, in words. */
  | {
      do: "plan";
      text: string;
      /** The idea is too large for the app, so it only begins it. */
      start: boolean;
      /** The start is texts, and no programs. */
      onlyTexts?: boolean;
    }
  /** A web page that the idea names, and what the model got to read of it. */
  | {
      do: "open";
      address: string;
      /** Empty if it could not be opened. */
      text: string;
      /** False if some of it was left out. */
      whole: boolean;
      /** Websites that it names. */
      addresses: string[];
    }
  /** Files of the user that the idea names. The app works on a copy. */
  | { do: "copy"; from: string; files: number }
  | {
      do: "write";
      file: string;
      text: string;
      /** Why the model did it. */
      thought?: string;
      /** If it was worked out several times, how often, and how many answers said the same as this. */
      tried?: { all: number; same: number } | null;
    }
  | {
      do: "run";
      command: string;
      /** Why the model did it. */
      thought?: string;
      /** Without it, macOS keeps the command off the internet. */
      internet: boolean;
      /** Websites that were named in what it got from the internet. */
      addresses?: string[];
      /** Null if it is known to be harmless. */
      flag: Flag | null;
      /** Asking is over once it is allowed or was run. */
      state: "asking" | "allowed" | "ran" | "refused";
      output: string;
      /** Null if it did not run, or was stopped. */
      exitCode: number | null;
      timedOut: boolean;
    }
  /** What it did to its copy, to be put into the user's own files. It always asks. */
  | {
      do: "change";
      from: string;
      added: string[];
      changed: string[];
      removed: string[];
      state: "asking" | "allowed" | "done" | "refused";
      /** What to tell about the whole job after that. */
      made: Made;
    };

export interface Made {
  title: string;
  result: string;
  /** What is left for the user to do. */
  left: string[];
}

/** Asking means that something waits for the user's OK. */
export type JobStatus = "waiting" | "working" | "asking" | "done" | "stopped" | "undone" | "error";

/** One time that the app made something for an idea. */
export interface Job {
  id: string;
  /** Null if the idea is gone. */
  nodeId: string | null;
  /** Of the idea, as it was then. */
  title: string;
  /** What the user asked for, or empty. */
  wish: string;
  status: JobStatus;
  /** The app began it, and not the user. */
  alone: boolean;
  steps: JobStep[];
  /** The idea that stands for what was made. Null if there is none, or not any more. */
  madeId: string | null;
  /** The command from before which its files can be put back. */
  putBack: string | null;
  error: string | null;
  createdAt: number;
}

/** What the app makes in a space. */
export interface Making {
  /** It makes things for new ideas by itself. */
  alone: boolean;
  /** It asks only about commands that are flagged, and not about each one. */
  auto: boolean;
  /** The newest first. */
  jobs: Job[];
}

/** The part of a dump that an idea came from. */
export interface Passage {
  entryId: string;
  start: number;
  end: number;
  text: string;
}

export interface PageLink {
  title: string;
  address: string;
}

/** What is behind an address: a page, or a file such as a PDF. */
export type WebPage = { html: string } | { fileName: string; bytes: Uint8Array };

/** One idea in a graph. */
export interface GraphNode {
  id: string;
  spaceId: SpaceId;
  kind: NodeKind;
  title: string;
  /**
   * What the person was talking about when it came up, such as "Podcast". The
   * title often does not say it. Null if it is not known.
   */
  about: string | null;
  /** Only for a web page. */
  address: string | null;
  notes: Note[];
  /** From the web. They change neither its links nor its topic. */
  findings: Finding[];
  /** Only for a todo. */
  done: boolean;
  /** Only for a todo, in local time, such as "2026-12-31". */
  due: string | null;
  /** In how many dumps it came up. */
  mentions: number;
  /** The user has changed it, so the model leaves it alone. */
  edited: boolean;
  /** Where it was last seen in the 3D view, or null if it is new. */
  place: [number, number, number] | null;
  createdAt: number;
  updatedAt: number;
}

/** Why two ideas belong together. It has no direction, so `a` sorts before `b`. */
export interface GraphEdge {
  id: string;
  a: string;
  b: string;
  reason: string;
  by: "model" | "user";
}

/** Ideas that belong together, by their links and by what they mean. */
export interface Topic {
  id: string;
  name: string;
  /** The idea first that the others hang on most. */
  nodeIds: string[];
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** The largest first. An idea is in one of them, or in none. */
  topics: Topic[];
}

/** What a dump did to the graph. */
export interface DumpResult {
  added: number;
  /** Ideas that were there already and came up again. */
  grown: number;
  links: number;
}

export type ModelState =
  { state: "starting" } | { state: "ready" } | { state: "error"; message: string };

export type SetupState =
  | { state: "checking" }
  | { state: "installing" }
  | { state: "downloading"; done: number; total: number }
  | { state: "done" }
  | { state: "error"; message: string };

/** A dump longer than this would keep the model busy for many minutes. */
export const MAX_DUMP_LENGTH = 100_000;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const SAMPLE_RATE = 16_000;
export const MAX_RECORDING_SECONDS = 60 * 60;
/** The speech model gets a longer recording in pieces of at most this. */
export const MAX_PIECE_SECONDS = 120;

export interface AppStatus {
  setup: SetupState;
  /** Splits dumps into ideas, links them, and answers questions. */
  chat: ModelState;
  speech: ModelState;
  /** Finds ideas by meaning. */
  meaning: ModelState;
}

/** What the user can change about an idea. Anything left out stays as it is. */
export interface NodeChanges {
  kind?: NodeKind;
  title?: string;
  /** All of them, in order. Those without an ID are new. */
  notes?: { id?: string; text: string }[];
  done?: boolean;
  due?: string | null;
}

export interface Moved {
  /** For `undoMove`. */
  id: string;
  ideas: number;
  /** Links to ideas that stayed behind, which are gone. */
  links: number;
}

export interface SearchResult {
  node: GraphNode;
  /** Null for the overall graph. */
  spaceName: string | null;
}

/** Something new about an idea, for the page about what is new. */
export interface News {
  node: GraphNode;
  /** Null for the overall graph. */
  spaceName: string | null;
}

/** What there is to see for someone who was away for a while. */
export interface SinceLast {
  /** They just came back, and nobody asked for this since. */
  isNew: boolean;
  /** When they were last here. */
  since: number;
  /** Ideas for which the app wants to do something, and asks first. */
  asking: News[];
  /** Ideas that the app made, and the names of those that they are for. */
  made: (News & { madeFor: string | null })[];
  /** Ideas for which the app found something, with only what is new. */
  found: (News & { findings: Finding[] })[];
  /** Older ideas that fit recent ones. */
  back: Back[];
}

/** An older idea that is worth another look. */
export interface Back extends News {
  /** The recent idea that it fits. */
  beside: GraphNode;
  /** What both are about, such as "both about sounds", or empty. */
  reason: string;
}

export interface ExportOptions {
  format: "markdown" | "json";
  /** Also the passages from the dumps, word for word. */
  originals: boolean;
  /** Only these ideas, or null for the whole graph. */
  nodeIds: string[] | null;
}

export interface ExportPreview {
  text: string;
  /** About how many tokens it takes in another model. */
  tokens: number;
  fileName: string;
}

/** A newer version of the app. */
export interface Update {
  version: string;
  /** What changed, one line each. */
  notes: string[];
  /** Of the download, in bytes. */
  size: number;
}

export type UpdateState =
  /** This copy of the app cannot be updated, for this reason. */
  | { state: "off"; reason: string }
  | { state: "none"; checkedAt: number | null }
  | { state: "checking" }
  | { state: "available"; update: Update }
  | { state: "downloading"; update: Update; done: number }
  /** Downloaded. The app restarts once nothing is going on. */
  | { state: "waiting"; update: Update }
  | { state: "installing"; update: Update }
  | { state: "failed"; message: string; update: Update | null };

export interface AppUpdate {
  /** The version that is running. */
  version: string;
  now: UpdateState;
}

/** One time that another AI app read something. */
export interface AppRead {
  id: string;
  /** What the app calls itself. */
  app: string;
  at: number;
  /** What it wanted, in words. */
  asked: string;
  /** What it got to see, if only by title. The titles are those of that time. */
  ideas: { id: string; title: string }[];
}

/** What connects another AI app, to be pasted there. */
export interface AppSetup {
  /** A command for the terminal. */
  claudeCode: string;
  /** For the file in which most other apps list their MCP servers. */
  other: string;
}

/** Everything the window can ask the main process to do. */
export interface BrainApi {
  getSettings(): Promise<Settings>;
  changeSettings(changes: Partial<Settings>): Promise<void>;
  /** Settings was chosen in the menu bar. */
  onOpenSettings(listener: () => void): () => void;

  getStatus(): Promise<AppStatus>;
  onStatus(listener: (status: AppStatus) => void): () => void;
  retrySetup(): Promise<void>;

  /** Oldest first. */
  listSpaces(): Promise<Space[]>;
  onSpaces(listener: (spaces: Space[]) => void): () => void;
  createSpace(name: string): Promise<Space>;
  renameSpace(id: string, name: string): Promise<void>;
  /** Its ideas and dumps go to the overall graph. */
  deleteSpace(id: string): Promise<void>;

  getGraph(spaceId: SpaceId): Promise<Graph>;
  /** Something in the graph of this space has changed. */
  onGraph(listener: (spaceId: SpaceId) => void): () => void;
  updateNode(id: string, changes: NodeChanges): Promise<void>;
  deleteNode(id: string): Promise<void>;
  addEdge(a: string, b: string, reason: string): Promise<void>;
  /** The model will not draw it again. */
  deleteEdge(id: string): Promise<void>;
  /** Links to ideas that stay behind are dropped. */
  moveNodes(ids: string[], spaceId: SpaceId): Promise<Moved>;
  /** Brings back the links, too. Only the last move can be undone. */
  undoMove(id: string): Promise<void>;
  /** How many open todos are due by a day, for each space that has any. */
  countDue(day: string): Promise<{ spaceId: SpaceId; count: number }[]>;
  /** Where ideas came to rest in the 3D view, by ID. */
  savePlaces(places: Record<string, [number, number, number]>): Promise<void>;
  getPassages(nodeId: string): Promise<Passage[]>;

  /** What was put into a space, oldest first. */
  listEntries(spaceId: SpaceId): Promise<Entry[]>;
  onEntry(listener: (entry: Entry) => void): () => void;
  /** `from` is the web page that the text is from. */
  addDump(spaceId: SpaceId, text: string, from?: PageLink): Promise<Entry>;
  /** Reads the text out of a file, and adds it like a dump. */
  addFile(spaceId: SpaceId, name: string, bytes: Uint8Array, address?: string): Promise<Entry>;
  /** Downloads a web page. The window reads it, because it knows HTML. */
  openPage(address: string): Promise<WebPage>;
  ask(spaceId: SpaceId, question: string): Promise<Entry>;
  stopEntry(id: string): Promise<void>;
  /** Do a dump or question again that failed, was stopped, or was undone. */
  retryEntry(id: string): Promise<void>;
  /** Take the ideas of a dump out again. Returns how many stay, because the
   * user edited them or they came up in other dumps too. */
  undoDump(id: string): Promise<number>;

  getLooking(spaceId: SpaceId): Promise<Looking>;
  onLooking(listener: (spaceId: SpaceId) => void): () => void;
  /** Whether the app looks into the new ideas of a space by itself. */
  setLookAlone(spaceId: SpaceId, on: boolean): Promise<void>;
  /** Looks something up on the web for an idea, and adds what it finds. */
  lookInto(nodeId: string): Promise<void>;
  stopLook(id: string): Promise<void>;
  /** Takes everything out again that it found. */
  undoLook(id: string): Promise<void>;
  /** The app does not add it again. */
  deleteFinding(id: string): Promise<void>;
  /** Only whether there is one. The key itself never comes back. */
  hasSearchKey(service: SearchService): Promise<boolean>;
  /** Tries it with one search first. Null takes it out. */
  saveSearchKey(service: SearchService, key: string | null): Promise<void>;

  getMaking(spaceId: SpaceId): Promise<Making>;
  onMaking(listener: (spaceId: SpaceId) => void): () => void;
  setMaking(spaceId: SpaceId, changes: { alone?: boolean; auto?: boolean }): Promise<void>;
  /** Makes something small for an idea, in a folder of its own. The wish can be empty. */
  makeFor(nodeId: string, wish: string): Promise<void>;
  /** Whether the command that a job is asking about may run. If not, the job ends. */
  answerJob(id: string, allow: boolean): Promise<void>;
  stopJob(id: string): Promise<void>;
  /** Takes out what it made. Its files go to the Trash. */
  undoJob(id: string): Promise<void>;
  /** Its files become what they were before the command in `putBack`. */
  putFilesBack(id: string): Promise<void>;
  /** In the Finder. */
  showFiles(id: string): Promise<void>;

  /** Best first. With no space, looks everywhere. */
  search(text: string, where: { spaceId: SpaceId } | null): Promise<SearchResult[]>;

  /** Null if they were never away for long. */
  getSinceLast(): Promise<SinceLast | null>;
  /** They are back after being away for a while. */
  onBack(listener: () => void): () => void;
  /** What other AI apps have read, newest first. */
  listAppReads(): Promise<AppRead[]>;
  onAppReads(listener: () => void): () => void;
  clearAppReads(): Promise<void>;
  getAppSetup(): Promise<AppSetup>;
  /** Hands an extension to the Claude app, which asks whether to install it. */
  addToClaude(): Promise<void>;

  previewExport(spaceId: SpaceId, options: ExportOptions): Promise<ExportPreview>;
  /** Lets the user pick where to save it. False if they changed their mind. */
  saveExport(spaceId: SpaceId, options: ExportOptions): Promise<boolean>;

  askForMicrophone(): Promise<boolean>;
  openMicrophoneSettings(): Promise<void>;
  /** 16 kHz mono samples in, text out. At most MAX_PIECE_SECONDS of them. */
  transcribe(samples: Float32Array): Promise<string>;

  getUpdate(): Promise<AppUpdate>;
  onUpdate(listener: (update: AppUpdate) => void): () => void;
  checkForUpdate(): Promise<void>;
  /** Downloads the update, and restarts the app once nothing is going on. */
  installUpdate(): Promise<void>;
  cancelUpdate(): Promise<void>;
  /** While this is on, the app does not restart by itself. */
  holdUpdate(hold: boolean): Promise<void>;
}
