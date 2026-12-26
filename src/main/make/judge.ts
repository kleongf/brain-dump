import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import type { Flag } from "@shared/types";
import { checkCommand } from "cc-safety-net/api";
import { type Command, forEachChild, parse, type SyntaxNode, type Word } from "unbash";

/** What the app knows about the folder that a command runs in. */
export interface Place {
  folder: string;
  /** The files that this job wrote itself, and what it wrote in them. */
  written: ReadonlyMap<string, string>;
}

/** Null if it may run without asking. The reason is for the user. */
type Verdict = Flag | null;

const unknown = (reason: string): Flag => ({ kind: "unknown", reason });
const destructive = (reason: string): Flag => ({ kind: "destructive", reason });

type Rule = (args: string[]) => boolean;

const always: Rule = () => true;
/** An option in any of its spellings: --output, --output=x, -o, -ox. */
const has = (args: string[], ...options: string[]): boolean =>
  args.some((arg) =>
    options.some((option) =>
      option.startsWith("--")
        ? // Many programs also take a name that is cut short.
          arg.length > 3 && option.startsWith(arg.split("=")[0]!)
        : /^-[^-]/.test(arg) && arg.includes(option[1]!),
    ),
  );
const names = (args: string[]): string[] => args.filter((arg) => !arg.startsWith("-"));
const without =
  (...options: string[]): Rule =>
  (args) =>
    !has(args, ...options);

/**
 * Programs that cannot lose anything, with what their arguments must be like.
 * Everything that is not here is flagged.
 */
const PROGRAMS: Record<string, Rule> = {
  ...Object.fromEntries(
    ["ls", "pwd", "echo", "printf", "cat", "head", "tail", "wc", "grep", "cut", "tr", "cmp"]
      .concat(["stat", "du", "df", "which", "type", "basename", "dirname", "realpath", "true"])
      .concat(["false", "test", "[", "cd", "mkdir", "touch", "sleep", "uname", "jq", "file"])
      .map((name) => [name, always]),
  ),
  diff: without("--output"),
  // Only to fetch something and print it.
  curl: (args) =>
    args.every((arg) => /^(-[sSLf]+|--silent|--location|--fail|https?:\/\/\S+)$/.test(arg)),
  date: (args) => args.every((arg) => arg.startsWith("+")),
  sort: without("-o", "--output", "--compress-program"),
  uniq: (args) => names(args).length < 2,
  find: (args) => !args.some((arg) => /^-(delete|exec|execdir|ok|okdir|fls|fprint.*)$/.test(arg)),
  // Printing lines is the only use of sed that is easy to check.
  sed: (args) => args[0] === "-n" && /^\d+(,(\d+|\$))?p$/.test(args[1] ?? "") && !has(args, "-i"),
};

/** Named so that the user gets a better reason than "not recognized". */
const DESTRUCTIVE: Record<string, string> = {
  rm: "It deletes files.",
  rmdir: "It deletes a folder.",
  unlink: "It deletes a file.",
  shred: "It destroys files.",
  mv: "It moves files, and can replace others.",
  cp: "It can replace files.",
  dd: "It can overwrite files or disks.",
  truncate: "It empties files.",
  tee: "It can overwrite files.",
  chmod: "It changes who can use files.",
  chown: "It changes who owns files.",
  kill: "It stops programs.",
  killall: "It stops programs.",
  pkill: "It stops programs.",
  sudo: "It asks for full control of the Mac.",
};

const RUNS_SCRIPTS: Record<string, RegExp> = {
  python: /\.py$/,
  python3: /\.py$/,
  node: /\.(js|mjs|cjs)$/,
  sh: /\.sh$/,
  bash: /\.sh$/,
  zsh: /\.sh$/,
};

/** The only parts of a command line that this file understands. */
const UNDERSTOOD = new Set([
  "Script", "Statement", "AndOr", "Pipeline", "Command", "Word", "Literal", "SingleQuoted",
  "DoubleQuoted", "Glob", "StarGlob", "QuestionGlob", "BracketGlob", "CommandExpansion", "Redirect",
  // Judged along with the command they belong to.
  "FileDescriptor", "Assignment",
]); // prettier-ignore

function* walk(node: SyntaxNode): Generator<SyntaxNode> {
  yield node;
  const children: SyntaxNode[] = [];
  forEachChild(node, (child) => {
    children.push(child);
  });
  for (const child of children) yield* walk(child);
}

const textOf = (word: Word): string => word.value ?? word.text;
/** What it says is exactly what the program gets, with nothing left to fill in. */
const isPlain = (word: Word): boolean => /^[\w./-]+$/.test(word.text);

export const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The text of a script that this job wrote, if nothing has changed it since. */
function ownScript(path: string, { folder, written }: Place): string | null {
  const name = normalize(path);
  const text = written.get(name);
  if (text === undefined) return null;
  try {
    const file = join(folder, name);
    // It could have been swapped for a link to something else.
    if (!lstatSync(file).isFile()) return null;
    return hashOf(readFileSync(file, "utf8")) === hashOf(text) ? text : null;
  } catch {
    return null;
  }
}

function judgeScript(program: string, args: Word[], place: Place, moves: boolean): Verdict {
  const [first] = args;
  // A name with spaces has quotes around it.
  const isName = first && (isPlain(first) || /^"[\w ./-]+"$/.test(first.text));
  const name = isName ? textOf(first) : "";
  if (!first || !RUNS_SCRIPTS[program]!.test(name)) {
    return unknown(`The app can’t tell what “${program}” would do here.`);
  }
  // After a "cd", the name could stand for another file.
  const text = moves ? null : ownScript(name, place);
  if (text === null) return unknown("It runs a script that was not written for this.");
  if (!name.endsWith(".sh")) return null;
  // One script that starts another is more than the app wants to follow.
  const inside = judgeLine(text, { ...place, written: new Map() });
  return inside && { ...inside, reason: `It runs ${name}. ${inside.reason}` };
}

function judgeProgram(command: Command, place: Place, moves: boolean): Verdict {
  if (command.prefix.length) return unknown("It changes a setting for the program it runs.");
  for (const redirect of command.redirects) {
    if (redirect.type !== "Redirect")
      return unknown("It passes text in a way the app can’t check.");
    const target = redirect.target ? textOf(redirect.target) : "";
    const operator = redirect.operator as string;
    if (operator === "<" || (operator === ">&" && /^[12]$/.test(target))) continue;
    if (target === "/dev/null") continue;
    const isNew =
      (operator === ">" || operator === ">>") &&
      !moves &&
      redirect.target &&
      isPlain(redirect.target) &&
      !existsSync(join(place.folder, target));
    if (!isNew) return destructive("It writes over a file, or adds to one.");
  }
  if (!command.name) return unknown("The app doesn’t know this command.");
  const program = textOf(command.name);
  const args = command.args.filter((arg) => arg.type === "Word");
  if (args.length !== command.args.length) {
    return unknown("The app can’t check all of this command.");
  }
  if (Object.hasOwn(DESTRUCTIVE, program)) return destructive(DESTRUCTIVE[program]!);
  if (Object.hasOwn(RUNS_SCRIPTS, program)) return judgeScript(program, args, place, moves);
  if (!Object.hasOwn(PROGRAMS, program)) {
    return unknown(`The app doesn’t know whether “${program}” is harmless.`);
  }
  if (!PROGRAMS[program]!(args.map(textOf))) {
    return unknown(`The app doesn’t know whether this use of “${program}” is harmless.`);
  }
  return null;
}

function judgeLine(line: string, place: Place): Verdict {
  let nodes: SyntaxNode[];
  try {
    nodes = [...walk(parse(line))];
  } catch {
    return unknown("The app can’t read this command.");
  }
  if (nodes.some((node) => "errors" in node && (node.errors as unknown[])?.length > 0)) {
    return unknown("The command is not complete.");
  }
  const commands = nodes.filter((node) => node.type === "Command");
  if (!commands.length) return unknown("There is no command in it.");
  const moves = commands.some(({ name }) => name && textOf(name) === "cd");
  const flags = nodes.flatMap((node): Flag[] => {
    if (node.type === "Command")
      return [judgeProgram(node, place, moves)].filter((flag) => flag !== null);
    if (!UNDERSTOOD.has(node.type)) return [unknown("The app can’t check all of this command.")];
    if (node.type === "Statement" && node.background) {
      return [unknown("It keeps running in the background.")];
    }
    return [];
  });
  return flags.find(({ kind }) => kind === "destructive") ?? flags[0] ?? null;
}

/**
 * Look at a command before it runs. Each check can flag it, and none can take
 * back what another one flagged: the lists above, a library that knows
 * destructive commands, and what the model itself said about the command.
 */
export function judgeCommand(command: string, place: Place, modelSays: boolean): Verdict {
  const own = judgeLine(command, place);
  // Our own reasons are plainer, so they go first.
  if (own?.kind === "destructive") return own;
  const checked = checkCommand({ command, cwd: place.folder });
  if (checked.kind === "deny") return destructive(checked.reason);
  return modelSays ? destructive("The model says that it may destroy something.") : own;
}
