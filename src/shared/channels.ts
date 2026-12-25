/** Names of the messages between the window and the main process. */
export const REQUESTS = [
  "getSettings",
  "changeSettings",
  "getStatus",
  "retrySetup",
  "listSpaces",
  "createSpace",
  "renameSpace",
  "deleteSpace",
  "getGraph",
  "updateNode",
  "deleteNode",
  "addEdge",
  "deleteEdge",
  "moveNodes",
  "undoMove",
  "countDue",
  "savePlaces",
  "getPassages",
  "listEntries",
  "addDump",
  "addFile",
  "ask",
  "stopEntry",
  "retryEntry",
  "undoDump",
  "search",
  "previewExport",
  "saveExport",
  "askForMicrophone",
  "openMicrophoneSettings",
  "transcribe",
] as const;

export type Request = (typeof REQUESTS)[number];

export const EVENTS = {
  status: "event:status",
  spaces: "event:spaces",
  graph: "event:graph",
  entry: "event:entry",
  openSettings: "event:open-settings",
} as const;
