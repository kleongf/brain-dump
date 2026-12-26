import { createHash } from "node:crypto";
import { type Dirent } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

/** What a job may get to see of the user's own files. It works on a copy. */
const MAX_PLACES = 2;
const MAX_FILES = 2_000;
const MAX_FILE_BYTES = 5_000_000;
const MAX_BYTES = 50_000_000;
/** How deep in the home folder a name is looked for, and in how many folders. */
const MAX_DEPTH = 4;
const MAX_FOLDERS = 5_000;

/** Full of things that nobody wrote, or that can be made again. */
const NOT_THEIRS =
  /^(node_modules|dist|build|out|target|venv|env|__pycache__|Library|Applications|.*\.app|.*\.photoslibrary)$/;
/** Everybody has these, so a mention of "documents" does not mean the folder. */
const COMMON =
  /^(desktop|documents|downloads|movies|music|pictures|public|work|projects|code|files|stuff|notes|ideas|test|tests|data|other|misc|archive|backup|home|games|books)$/;
/** Passwords and keys stay where they are, whatever anybody allowed. */
const SECRET =
  /secret|credential|password|passwd|token|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p12|pfx|jks|kdbx?|keychain(-db)?|ovpn|gpg|asc|mobileconfig|wallet)$/i;

const isLeftOut = (name: string) =>
  name.startsWith(".") || NOT_THEIRS.test(name) || SECRET.test(name);

const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

const listed = (folder: string): Promise<Dirent[]> =>
  readdir(folder, { withFileTypes: true }).catch(() => []);

/** A folder of the user, and never all of them at once. */
async function isAllowed(path: string, home: string): Promise<boolean> {
  const real = await realpath(path).catch(() => null);
  if (!real || !real.startsWith(home + sep)) return false;
  return !relative(home, real).split(sep).some(isLeftOut);
}

/**
 * The files and folders in the user's home folder that a text names: by a path,
 * by the name of a folder, or by the name of a file with its ending.
 */
export async function findNamed(text: string, homeFolder: string): Promise<string[]> {
  const home = await realpath(homeFolder).catch(() => null);
  if (!home) return [];
  const found: string[] = [];
  for (const [, quoted, bare] of text.matchAll(
    /["“'`](~?\/[^"”'`\n]+)["”'`]|(~\/\S+|\/Users\/\S+)/g,
  )) {
    const path = (quoted ?? bare!.replace(/[.,;:!?)]+$/, "")).replace(/^~/, home);
    if (await isAllowed(path, home)) found.push(await realpath(path));
  }
  if (found.length) return found.slice(0, MAX_PLACES);

  const said = plain(text);
  let level = [home];
  let seen = 0;
  for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const folder of level) {
      if (++seen > MAX_FOLDERS || found.length >= MAX_PLACES) break;
      for (const entry of await listed(folder)) {
        const { name } = entry;
        if (isLeftOut(name)) continue;
        const path = join(folder, name);
        if (entry.isDirectory()) {
          const words = plain(name);
          const isNamed = words.length > 5 && !COMMON.test(words.trim()) && said.includes(words);
          if (isNamed) found.push(path);
          else next.push(path);
        } else if (
          entry.isFile() &&
          /\.\w+$/.test(name) &&
          text.toLowerCase().includes(name.toLowerCase())
        ) {
          found.push(path);
        }
      }
    }
    level = next;
  }
  return found.slice(0, MAX_PLACES);
}

const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** What a file said, by its path inside of what was copied. "" is a file alone. */
export type Copied = Record<string, string>;

/** Every file in there that may be looked at, with what it is made of. */
async function* filesIn(
  place: string,
  inside = "",
): AsyncGenerator<{ name: string; bytes: Buffer }> {
  const path = join(place, inside);
  const stats = await lstat(path).catch(() => null);
  // Links could lead anywhere.
  if (stats?.isFile() && stats.size <= MAX_FILE_BYTES) {
    const bytes = await readFile(path).catch(() => null);
    if (bytes && !bytes.includes("PRIVATE KEY-----")) yield { name: inside, bytes };
  } else if (stats?.isDirectory()) {
    for (const { name } of (await listed(path)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!isLeftOut(name)) yield* filesIn(place, join(inside, name));
    }
  }
}

/** Copies what the user has there, without passwords, and says what each file was. */
export async function copyIn(place: string, folder: string): Promise<Copied> {
  const to = join(folder, basename(place));
  const copied: Copied = {};
  let size = 0;
  for await (const { name, bytes } of filesIn(place)) {
    size += bytes.length;
    if (size > MAX_BYTES || Object.keys(copied).length >= MAX_FILES) break;
    await mkdir(dirname(join(to, name)), { recursive: true });
    await copyFile(join(place, name), join(to, name));
    copied[name] = hashOf(bytes);
  }
  return copied;
}

export interface Changes {
  added: string[];
  changed: string[];
  removed: string[];
}

/** What a job did to its copy. Programs leave things behind that nobody wants, such as caches. */
export async function changesIn(place: string, folder: string, copied: Copied): Promise<Changes> {
  const changes: Changes = { added: [], changed: [], removed: [] };
  const now = new Set<string>();
  for await (const { name, bytes } of filesIn(join(folder, basename(place)))) {
    now.add(name);
    const before = Object.hasOwn(copied, name) ? copied[name] : null;
    if (before === null) changes.added.push(name);
    else if (before !== hashOf(bytes)) changes.changed.push(name);
  }
  // A file that became too large or a link is not gone, so only what is really not there counts.
  for (const name of Object.keys(copied)) {
    if (now.has(name)) continue;
    if (!(await lstat(join(folder, basename(place), name)).catch(() => null))) {
      changes.removed.push(name);
    }
  }
  return changes;
}

const keptAt = (kept: string, place: string, name: string) => join(kept, name || basename(place));

async function hashAt(path: string): Promise<string | null> {
  const stats = await lstat(path).catch(() => null);
  if (!stats) return null;
  return stats.isFile() ? hashOf(await readFile(path)) : "not a file";
}

/** Nothing on the way to a file may be a link that leads out of its folder. */
async function isInside(path: string, place: string): Promise<boolean> {
  let folder = dirname(path);
  while (!(await lstat(folder).catch(() => null))) folder = dirname(folder);
  const [real, root] = await Promise.all([realpath(folder), realpath(dirname(place))]);
  const wanted = join(root, relative(dirname(place), folder));
  return real === wanted;
}

/**
 * Puts what a job did into the user's own files, after a yes. What was there
 * goes into "kept". If the user changed one of the files since, nothing happens.
 */
export async function applyChanges(
  place: string,
  folder: string,
  copied: Copied,
  { added, changed, removed }: Changes,
  kept: string,
  toTrash: (path: string) => Promise<void>,
): Promise<void> {
  for (const name of [...added, ...changed, ...removed]) {
    const path = join(place, name);
    const before = Object.hasOwn(copied, name) ? copied[name]! : null;
    if ((await hashAt(path)) !== before || !(await isInside(path, place))) {
      throw new Error(
        `“${name || basename(place)}” was changed in the meantime, so nothing was put there.`,
      );
    }
  }
  for (const name of [...changed, ...removed]) {
    await mkdir(dirname(keptAt(kept, place, name)), { recursive: true });
    await copyFile(join(place, name), keptAt(kept, place, name));
  }
  for (const name of [...added, ...changed]) {
    await mkdir(dirname(join(place, name)), { recursive: true });
    await copyFile(join(folder, basename(place), name), join(place, name));
  }
  for (const name of removed) await toTrash(join(place, name));
}

/** Takes that back, except in files that the user has changed since. */
export async function takeBack(
  place: string,
  folder: string,
  { added, changed, removed }: Changes,
  kept: string,
  toTrash: (path: string) => Promise<void>,
): Promise<void> {
  const isAsWeLeftIt = async (name: string) =>
    (await hashAt(join(place, name))) === (await hashAt(join(folder, basename(place), name)));
  for (const name of changed) {
    if (await isAsWeLeftIt(name)) {
      await copyFile(keptAt(kept, place, name), join(place, name));
    }
  }
  for (const name of removed) {
    if ((await hashAt(join(place, name))) !== null) continue;
    await mkdir(dirname(join(place, name)), { recursive: true });
    await copyFile(keptAt(kept, place, name), join(place, name));
  }
  for (const name of added) if (await isAsWeLeftIt(name)) await toTrash(join(place, name));
}
