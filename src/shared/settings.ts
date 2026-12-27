/** What can be chosen on the settings page. Saved in settings.json. */

export const MODES = ["system", "light", "dark"] as const;
export type Mode = (typeof MODES)[number];

export const TEXT_SIZES = ["small", "medium", "large"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const SEND_KEYS = ["enter", "command-enter"] as const;
export type SendKeys = (typeof SEND_KEYS)[number];

/** Where the app looks things up. */
export const SEARCH_SERVICES = {
  duckduckgo: { name: "DuckDuckGo", takesKey: false },
  tavily: { name: "Tavily", takesKey: true },
} satisfies Record<string, { name: string; takesKey: boolean }>;
export type SearchService = keyof typeof SEARCH_SERVICES;

/** Every color in the app is mixed from these numbers, in styles.css. */
export interface Palette {
  /** An OKLCH hue, from 0 to 360. */
  hue: number;
  /** A second hue, for small touches beside the first. */
  hue2: number;
  /** How colorful it is, from 0 (gray) to 1. */
  tint: number;
}

export const PALETTES = {
  ocean: { name: "Ocean", hue: 255, hue2: 185, tint: 1 },
  iris: { name: "Iris", hue: 293, hue2: 345, tint: 1 },
  rose: { name: "Rose", hue: 5, hue2: 55, tint: 1 },
  sunset: { name: "Sunset", hue: 45, hue2: 10, tint: 1 },
  forest: { name: "Forest", hue: 155, hue2: 95, tint: 1 },
  lagoon: { name: "Lagoon", hue: 200, hue2: 280, tint: 1 },
  graphite: { name: "Graphite", hue: 260, hue2: 260, tint: 0 },
} satisfies Record<string, Palette & { name: string }>;

export type PaletteId = keyof typeof PALETTES | "custom";

/**
 * Things a shortcut can do, with the keys they start with. The names of the
 * keys are those of KeyboardEvent.code, after Control, Alt, Shift, and Meta.
 */
export const ACTIONS = {
  microphone: { label: "Microphone", keys: "Control+KeyM" },
  search: { label: "Find ideas", keys: "Meta+KeyK" },
  ask: { label: "Switch between dumping and asking", keys: "Meta+KeyJ" },
  newSpace: { label: "New space", keys: "Meta+KeyN" },
  sidebar: { label: "Show or hide the sidebar", keys: "Meta+KeyB" },
  list: { label: "Switch between graph and list", keys: "Shift+Meta+KeyG" },
  mode: { label: "Switch between light and dark", keys: "Shift+Meta+KeyL" },
  settings: { label: "Open or close settings", keys: "Meta+Comma" },
} satisfies Record<string, { label: string; keys: string }>;

export type Action = keyof typeof ACTIONS;

export interface Settings {
  mode: Mode;
  palette: PaletteId;
  /** The hue of the custom palette. */
  customHue: number;
  textSize: TextSize;
  /** Draws ideas in the graph as the five Platonic solids, and otherwise as balls. */
  solids: boolean;
  sendKeys: SendKeys;
  /** Shows the most useful keys under the text box. */
  keyHints: boolean;
  /** Opens the page about what is new when the user was away for a while. */
  showNews: boolean;
  searchService: SearchService;
  /** Asks GitHub for a new version now and then. */
  checkUpdates: boolean;
  /** Spaces that other AI apps may read. "" stands for the overall graph. */
  spacesForApps: string[];
  /** Only the shortcuts that were changed. */
  keys: Partial<Record<Action, string>>;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "system",
  palette: "iris",
  customHue: 320,
  textSize: "medium",
  solids: true,
  sendKeys: "enter",
  keyHints: true,
  showNews: true,
  searchService: "duckduckgo",
  checkUpdates: true,
  spacesForApps: [],
  keys: {},
};

const oneOf = (choices: readonly string[]) => (value: unknown) => choices.includes(value as string);
const isBoolean = (value: unknown) => typeof value === "boolean";

const isKeys = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([action, keys]) =>
      Object.hasOwn(ACTIONS, action) && typeof keys === "string" && keys.length < 60,
  );

/** A setting that fails its check keeps the value it had. */
const CHECKS: { [Name in keyof Settings]: (value: unknown) => boolean } = {
  mode: oneOf(MODES),
  palette: oneOf([...Object.keys(PALETTES), "custom"]),
  customHue: (value) => typeof value === "number" && value >= 0 && value <= 360,
  textSize: oneOf(TEXT_SIZES),
  solids: isBoolean,
  sendKeys: oneOf(SEND_KEYS),
  keyHints: isBoolean,
  showNews: isBoolean,
  searchService: oneOf(Object.keys(SEARCH_SERVICES)),
  checkUpdates: isBoolean,
  spacesForApps: (value) =>
    Array.isArray(value) && value.every((id) => typeof id === "string" && id.length < 100),
  keys: isKeys,
};

/** The settings with these changes, leaving out anything that makes no sense. */
export function withChanges(settings: Settings, changes: unknown): Settings {
  if (typeof changes !== "object" || changes === null) return settings;
  const good = Object.entries(changes).filter(
    ([name, value]) => Object.hasOwn(CHECKS, name) && CHECKS[name as keyof Settings](value),
  );
  return { ...settings, ...(Object.fromEntries(good) as Partial<Settings>) };
}

export function paletteOf({ palette, customHue }: Settings): Palette {
  if (palette !== "custom") return PALETTES[palette];
  return { hue: customHue, hue2: (customHue + 50) % 360, tint: 1 };
}

export function keysFor(settings: Settings, action: Action): string {
  return settings.keys[action] ?? ACTIONS[action].keys;
}
