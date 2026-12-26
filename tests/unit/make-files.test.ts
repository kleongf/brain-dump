import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { applyChanges, changesIn, copyIn, findNamed, takeBack } from "../../src/main/make/files";

let root: string;
let home: string;
let job: string;
const toTrash = (path: string) => rm(path, { recursive: true });
const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "files-")));
  home = join(root, "home");
  job = join(root, "job");
  await mkdir(job, { recursive: true });
  await put(join(home, "Projects/bird-feeder/plan.txt"), "Wood");
  await put(join(home, "Projects/bird-feeder/parts/list.csv"), "screw,4");
  await put(join(home, "Documents/budget 2027.csv"), "rent,900");
});
afterEach(() => rm(root, { recursive: true, force: true }));

test("a text names a folder by its name or its path, and a file by its whole name", async () => {
  const feeder = join(home, "Projects/bird-feeder");
  expect(await findNamed("Finish the bird feeder this week", home)).toEqual([feeder]);
  expect(await findNamed("Look at ~/Projects/bird-feeder, please", home)).toEqual([feeder]);
  expect(await findNamed("Add it to budget 2027.csv", home)).toEqual([
    join(home, "Documents/budget 2027.csv"),
  ]);
  expect(await findNamed("Feed the birds. Sort my documents and projects.", home)).toEqual([]);
});

test("not everything can be named", async () => {
  await put(join(home, ".ssh/id_rsa"), "x");
  await put(join(home, "Library/Bird Songs/a.txt"), "x");
  await put(join(home, "passwords/list.txt"), "x");
  await symlink(root, join(home, "way-out"));
  for (const path of ["~/.ssh", "~/", "~/Library/Mail", "~/passwords", "~/way-out", "~/../job"]) {
    expect(await findNamed(`Look at ${path}`, home), path).toEqual([]);
  }
  expect(await findNamed("My bird songs, and the passwords", home)).toEqual([]);
});

test("passwords, keys, and links stay behind", async () => {
  const place = join(home, "Projects/bird-feeder");
  for (const name of [".env", ".git/config", "id_ed25519", "server.pem", "api-token.txt"]) {
    await put(join(place, name), "hunter2");
  }
  await put(join(place, "notes.txt"), "-----BEGIN OPENSSH PRIVATE KEY-----");
  await put(join(home, "Diary/today.txt"), "hunter2");
  await symlink(join(home, "Diary"), join(place, "diary"));
  const copied = await copyIn(place, job);
  expect(Object.keys(copied).sort()).toEqual(["parts/list.csv", "plan.txt"]);
  expect(existsSync(join(job, "bird-feeder/diary"))).toBe(false);
});

test("changes go into the user’s files, and can be taken back", async () => {
  const place = join(home, "Projects/bird-feeder");
  const copy = join(job, "bird-feeder");
  const kept = join(root, "kept");
  const copied = await copyIn(place, job);
  expect(await changesIn(place, job, copied)).toEqual({ added: [], changed: [], removed: [] });
  await put(join(copy, "plan.txt"), "Oak");
  await put(join(copy, "new/roof.txt"), "Tin");
  await rm(join(copy, "parts/list.csv"));
  // A program that runs leaves such things behind.
  await put(join(copy, "__pycache__/a.pyc"), "x");
  const changes = await changesIn(place, job, copied);
  expect(changes).toEqual({
    added: ["new/roof.txt"],
    changed: ["plan.txt"],
    removed: ["parts/list.csv"],
  });

  await applyChanges(place, job, copied, changes, kept, toTrash);
  expect(await readFile(join(place, "plan.txt"), "utf8")).toBe("Oak");
  expect(await readFile(join(place, "new/roof.txt"), "utf8")).toBe("Tin");
  expect(existsSync(join(place, "parts/list.csv"))).toBe(false);

  // What the user did since then stays.
  await put(join(place, "new/roof.txt"), "Copper");
  await takeBack(place, job, changes, kept, toTrash);
  expect(await readFile(join(place, "plan.txt"), "utf8")).toBe("Wood");
  expect(await readFile(join(place, "parts/list.csv"), "utf8")).toBe("screw,4");
  expect(await readFile(join(place, "new/roof.txt"), "utf8")).toBe("Copper");
});

test("nothing is changed if the user changed it first, or if a link leads out", async () => {
  const place = join(home, "Projects/bird-feeder");
  const copied = await copyIn(place, job);
  await put(join(job, "bird-feeder/plan.txt"), "Oak");
  await put(join(job, "bird-feeder/way/x.txt"), "x");
  const changes = await changesIn(place, job, copied);
  await symlink(join(home, "Documents"), join(place, "way"));
  const apply = () => applyChanges(place, job, copied, changes, join(root, "kept"), toTrash);
  await expect(apply()).rejects.toThrow("changed in the meantime");
  await rm(join(place, "way"));
  await put(join(place, "plan.txt"), "Mine");
  await expect(apply()).rejects.toThrow("changed in the meantime");
  expect(await readFile(join(place, "plan.txt"), "utf8")).toBe("Mine");
  expect(existsSync(join(home, "Documents/x.txt"))).toBe(false);
});

test("a single file works like a folder with one", async () => {
  const place = join(home, "Documents/budget 2027.csv");
  const copied = await copyIn(place, job);
  await put(join(job, "budget 2027.csv"), "rent,950");
  const changes = await changesIn(place, job, copied);
  expect(changes.changed).toEqual([""]);
  const kept = join(root, "kept");
  await applyChanges(place, job, copied, changes, kept, toTrash);
  expect(await readFile(place, "utf8")).toBe("rent,950");
  await takeBack(place, job, changes, kept, toTrash);
  expect(await readFile(place, "utf8")).toBe("rent,900");
});
