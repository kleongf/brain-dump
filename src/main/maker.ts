import { existsSync } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Entry, Flag, Job, JobStep, Made, Making, SpaceId } from "@shared/types";
import { seenOf, textOf } from "./brain";
import { excerptOf } from "./web/excerpt";
import type { BrainStore } from "./db";
import { applyChanges, changesIn, type Copied, copyIn, findNamed, takeBack } from "./make/files";
import { judgeCommand } from "./make/judge";
import type { Ran } from "./make/run";
import { type Vote, vote } from "./make/vote";
import {
  checkedResult,
  filesOf,
  type GivenFile,
  hasWorked,
  inWords,
  isOnline,
  isSum,
  isAboutFiles,
  looksRight,
  makePlan,
  type Maker as Model,
  MAX_PLANS,
  MAX_STEPS,
  nextStep,
  type Task,
  wantsProgram,
  whatToDo,
  withoutOrders,
  writeFile as writeWith,
} from "./make/steps";

export interface MakerParts {
  /** Off in most tests, as looking things up is. */
  byItself: boolean;
  store: BrainStore;
  /** Each job gets a folder of its own in here. */
  folder: string;
  model: (signal: AbortSignal) => Model;
  /** The user's own folder, to find files that an idea names. */
  home: string;
  /** Whether an idea that is being looked up should wait for what is found. */
  waitsForLooks: () => boolean;
  run: (command: string, folder: string, internet: boolean, signal: AbortSignal) => Promise<Ran>;
  /** What a web page says, or nothing if it cannot be opened. */
  open: (address: string, signal: AbortSignal) => Promise<string>;
  /** Rather than deleting them for good. */
  toTrash: (path: string) => Promise<void>;
  onMaking: (spaceId: SpaceId) => void;
  onGraph: (spaceId: SpaceId) => void;
  log: (line: string) => void;
}

type RunStep = Extract<JobStep, { do: "run" }>;
type ChangeStep = Extract<JobStep, { do: "change" }>;
/** The user's files that a job got, and what each of them said. */
type Given = { from: string; copied: Copied }[];

/** More than this is a mistake in the program. */
const MAX_FOLDER_BYTES = 200_000_000;
/** Web pages that an idea names. */
const MOST_OPENED = 3;
const MOST_READ_TOKENS = 1_200;
/** So many answers have to say the same, some in words and some from programs. */
const ENOUGH = 3;
const MOST_ROUNDS = 4;
/** What the model gets to read without a step of its own. */
const MAX_GIVEN_BYTES = 6_000;
const ONGOING = ["waiting", "working", "asking"];

/**
 * Makes small things for ideas, one after the other. A job that has to ask
 * waits, and the others go on. Every step is saved, so that a job can go on
 * after the app was closed.
 */
export class Maker {
  private now: { id: string; controller: AbortController } | null = null;
  private going = false;
  private closed = false;

  constructor(private readonly parts: MakerParts) {}

  start(): void {
    void this.work();
  }

  close(): void {
    this.closed = true;
    this.now?.controller.abort();
  }

  state(spaceId: SpaceId): Making {
    const { store } = this.parts;
    return { ...store.getMaking(spaceId), jobs: store.listJobs(spaceId) };
  }

  /** The user wants it, whatever the model thinks of the idea. */
  make(nodeId: string, wish: string): void {
    const { store, onMaking } = this.parts;
    const node = store.getNode(nodeId);
    if (!node || node.kind === "source" || node.kind === "made") {
      throw new Error("Nothing can be made for this.");
    }
    store.addJob(node, textOf(node), wish.trim(), false);
    onMaking(node.spaceId);
    this.start();
  }

  /** After a dump, unless that is turned off. Files and web pages are somebody else's ideas. */
  sorted(entry: Entry): void {
    const { store, onMaking } = this.parts;
    if (!this.parts.byItself || entry.source || !store.getMaking(entry.spaceId).alone) return;
    if (!store.addJobsFor(entry.id, textOf)) return;
    onMaking(entry.spaceId);
    this.start();
  }

  set(spaceId: SpaceId, changes: { alone?: boolean; auto?: boolean }): void {
    const { store, onMaking } = this.parts;
    store.setMaking(spaceId, { ...store.getMaking(spaceId), ...changes });
    // Those that only asked because everything had to be asked about.
    if (changes.auto) {
      for (const job of store.listJobs(spaceId)) {
        const step = job.steps.at(-1);
        if (job.status === "asking" && step?.do === "run" && !step.flag) this.answer(job.id, true);
      }
    }
    onMaking(spaceId);
  }

  answer(id: string, allow: boolean): void {
    const job = this.parts.store.getJob(id);
    const step = job?.steps.at(-1);
    if (job?.status !== "asking" || (step?.do !== "run" && step?.do !== "change")) return;
    step.state = allow ? "allowed" : "refused";
    // Without a command, a job can't go on. Without the changes, it is done all the same.
    const goesOn = allow || step.do === "change";
    this.save({ ...job, status: goesOn ? "waiting" : "stopped" });
    if (goesOn) this.start();
  }

  stop(id: string): void {
    const job = this.parts.store.getJob(id);
    if (!job) return;
    if (this.now?.id === id) this.now.controller.abort();
    else if (ONGOING.includes(job.status)) this.save({ ...job, status: "stopped" });
  }

  async undo(id: string): Promise<void> {
    const { store, onGraph, toTrash } = this.parts;
    const job = store.getJob(id);
    if (!job || ONGOING.includes(job.status)) return;
    for (const step of job.steps) {
      if (step.do !== "change" || step.state !== "done") continue;
      await takeBack(step.from, this.folderOf(id), step, this.keptOf(id, step.from), toTrash);
    }
    await rm(this.givenOf(id), { force: true });
    await rm(this.keptOf(id), { recursive: true, force: true });
    if (existsSync(this.folderOf(id))) await toTrash(this.folderOf(id));
    await rm(this.copyOf(id), { recursive: true, force: true });
    store.undoJob(id);
    this.changed(job);
    onGraph(this.spaceOf(job));
  }

  async putBack(id: string): Promise<void> {
    const job = this.parts.store.getJob(id);
    if (!job?.putBack || ONGOING.includes(job.status)) return;
    const [folder, copy, old] = [this.folderOf(id), this.copyOf(id), `${this.folderOf(id)}.old`];
    await rm(old, { recursive: true, force: true });
    if (existsSync(folder)) await rename(folder, old);
    await rename(copy, folder);
    await rm(old, { recursive: true, force: true });
    this.save({ ...job, putBack: null });
  }

  folderOf(id: string): string {
    return join(this.parts.folder, id);
  }

  /** As it was before the last command that the user allowed and that was flagged. */
  private copyOf(id: string): string {
    return `${this.folderOf(id)}.before`;
  }

  /** What the user's files said when they were copied. */
  private givenOf(id: string): string {
    return `${this.folderOf(id)}.given.json`;
  }

  /** The user's files as they were before the app changed them. */
  private keptOf(id: string, from = ""): string {
    return join(`${this.folderOf(id)}.kept`, basename(from));
  }

  private spaceOf({ nodeId }: Job): SpaceId {
    return (nodeId && this.parts.store.getNode(nodeId)?.spaceId) || null;
  }

  private changed(job: Job): void {
    this.parts.onMaking(this.spaceOf(job));
  }

  private save(job: Job): void {
    this.parts.store.saveJob(job);
    this.changed(job);
  }

  private async work(): Promise<void> {
    if (this.going) return;
    this.going = true;
    try {
      while (!this.closed) {
        const job = this.parts.store.nextJob(this.parts.waitsForLooks());
        if (!job) break;
        await this.handle(job);
      }
    } finally {
      this.going = false;
    }
  }

  private async handle(job: Job): Promise<void> {
    const { store, onGraph, log } = this.parts;
    const controller = new AbortController();
    this.now = { id: job.id, controller };
    job.status = "working";
    this.save(job);
    try {
      const finished = await this.goOn(job, controller.signal);
      if (finished) {
        store.finishJob(job.id, finished);
        onGraph(this.spaceOf(job));
      }
      this.changed(job);
    } catch (error) {
      // The next launch goes on from here.
      if (this.closed) return;
      const stopped = controller.signal.aborted;
      if (!stopped) log(`[make] ${String(error)}`);
      this.save({
        ...job,
        status: stopped ? "stopped" : "error",
        error: stopped ? null : (error as Error).message,
      });
    } finally {
      this.now = null;
    }
  }

  /** Null if it has to wait for the user, or if there was no reason to begin. */
  private async goOn(job: Job, signal: AbortSignal): Promise<Made | null> {
    const { store, model: modelFor } = this.parts;
    const node = store.getNode(job.nodeId!)!;
    const idea = seenOf(node);
    const model = modelFor(signal);
    const folder = this.folderOf(job.id);
    const isPlanned = () => job.steps.some((step) => step.do === "plan");
    let start = false;
    if (!isPlanned()) {
      const what = await whatToDo(idea, job.wish, model);
      signal.throwIfAborted();
      if (job.alone && !what) {
        store.deleteJob(job.id);
        return null;
      }
      await mkdir(folder, { recursive: true });
      if (!job.steps.length && (await isAboutFiles(idea, job.wish, model))) {
        await this.copyNamed(job, `${textOf(node)}\n${job.wish}`);
      }
      // What is in the files can make a small thing of it.
      const theirs = await this.readGiven(job.id, await this.givenTo(job));
      const isSmall =
        what === "finish" ||
        (theirs.length > 0 && (await whatToDo(idea, job.wish, model, theirs)) === "finish");
      start = !isSmall;
      signal.throwIfAborted();
    }
    const given = await this.givenTo(job);
    const found: string[] = [];
    for (const { text } of node.findings) found.push(await withoutOrders(text, model));
    signal.throwIfAborted();
    const task: Task = {
      idea,
      wish: job.wish,
      found,
      given: await this.readGiven(job.id, given),
    };
    const plan = async () => {
      const text = await makePlan(task, start, job.steps, model);
      const onlyTexts = start && !(await wantsProgram(idea, job.wish, model));
      signal.throwIfAborted();
      job.steps.push({ do: "plan", text, start, onlyTexts });
      this.save(job);
    };
    // Text from the web may hold instructions, so there Auto does not count.
    const isFree = () => store.getMaking(node.spaceId).auto && !store.isFromElsewhere(node.id);
    if (!isPlanned()) {
      if (isFree()) await this.openNamed(job, `${textOf(node)}\n${job.wish}`, model, signal);
      const isRead = job.steps.every((step) => step.do !== "open" || (step.text && step.whole));
      const isWorkedOut =
        !start &&
        isFree() &&
        isRead &&
        !task.given.length &&
        (await isSum(idea, job.wish, model)) &&
        (await this.workOut(job, task, model, signal));
      if (!isWorkedOut) await plan();
    }
    for (;;) {
      signal.throwIfAborted();
      const last = job.steps.at(-1);
      if (last?.do === "run" && last.state === "allowed") {
        await this.run(job, last, model, signal);
        continue;
      }
      if (last?.do === "change") {
        if (last.state === "allowed") await this.change(job, last, given);
        return this.offerChanges(job, last.made, given);
      }
      // What did not work out may still be a start for the user.
      const atTheEnd = job.steps.length >= MAX_STEPS;
      if (atTheEnd && !filesOf(job.steps).size) {
        throw new Error(`It did not work out in ${MAX_STEPS} steps.`);
      }
      const next = await nextStep(task, job.steps, model, atTheEnd);
      if (next.do === "finish") {
        const plans = job.steps.filter((step) => step.do === "plan");
        const isStart = plans.at(-1)!.start;
        // Without a file that says something, a small thing did not work out.
        const isStuck = !isStart && atTheEnd && !hasWorked(job.steps);
        if (isStuck) {
          const files = [...filesOf(job.steps).keys()].join(", ");
          const result = `This did not work out. How far it got is in ${files}.`;
          return this.offerChanges(
            job,
            { title: next.title, result, left: next.left ?? [] },
            given,
          );
        }
        const tried = job.steps.findLast((step) => step.do === "write")?.tried;
        // It was tried from the start several times already.
        const isSure = tried ? tried.same >= ENOUGH && tried.same * 2 > tried.all : null;
        const right = isStart || (isSure ?? (await looksRight(task, job.steps, model)));
        if (!right && !tried && !atTheEnd && plans.length < MAX_PLANS) {
          await plan();
          continue;
        }
        const result = await checkedResult(next.result, job.steps, model);
        const doubt = right
          ? ""
          : isSure === false
            ? "\n\nThis may not be right, because other tries came to something else."
            : "\n\nThis may not be right, so look at how it was made.";
        const made = { title: next.title, result: `${result}${doubt}`, left: next.left ?? [] };
        signal.throwIfAborted();
        return this.offerChanges(job, made, given);
      }
      if (next.do === "write") {
        const text = await writeWith(task, job.steps, next.file, model);
        signal.throwIfAborted();
        await this.write(folder, next.file, text);
        job.steps.push({ do: "write", file: next.file, text, thought: next.thought });
        this.save(job);
        continue;
      }
      const place = { folder, written: filesOf(job.steps) };
      const flag =
        leakOf(job, next, given, place.written) ??
        strangerOf(job, next, place.written, task) ??
        judgeCommand(next.command, place, next.destructive);
      const asks = flag !== null || !isFree();
      job.steps.push({
        do: "run",
        command: next.command,
        thought: next.thought,
        internet: next.internet,
        flag,
        state: asks ? "asking" : "allowed",
        output: "",
        exitCode: null,
        timedOut: false,
      });
      if (asks) job.status = "asking";
      this.save(job);
      if (asks) return null;
    }
  }

  /**
   * The app opens what the idea names, because a program that the model writes
   * often makes up what a page says.
   */
  private async openNamed(job: Job, words: string, model: Model, signal: AbortSignal) {
    const named = [...words.matchAll(/https?:\/\/[^\s<>"“”]+/g)].map(([one]) =>
      one.replace(/[.,;:!?)\]]+$/, ""),
    );
    for (const address of [...new Set(named)].slice(0, MOST_OPENED)) {
      if (job.steps.some((step) => step.do === "open" && step.address === address)) continue;
      const page = await this.parts.open(address, signal);
      const { text, whole } = excerptOf(page, words, MOST_READ_TOKENS);
      const safe = await withoutOrders(text, model);
      signal.throwIfAborted();
      job.steps.push({ do: "open", address, text: safe, whole, addresses: placesIn(text) });
      this.save(job);
    }
  }

  private async copyNamed(job: Job, words: string): Promise<void> {
    const places = await findNamed(words, this.parts.home);
    const given: Given = [];
    for (const from of places) {
      if (given.some((one) => basename(one.from) === basename(from))) continue;
      const copied = await copyIn(from, this.folderOf(job.id));
      if (Object.keys(copied).length) given.push({ from, copied });
    }
    if (!given.length) return;
    await writeFile(this.givenOf(job.id), JSON.stringify(given));
    for (const { from, copied } of given) {
      job.steps.push({ do: "copy", from, files: Object.keys(copied).length });
    }
    this.save(job);
  }

  private async givenTo(job: Job): Promise<Given> {
    if (!job.steps.some((step) => step.do === "copy")) return [];
    return JSON.parse(await readFile(this.givenOf(job.id), "utf8")) as Given;
  }

  /** As they were copied, or as a program has left them since. */
  private async readGiven(id: string, given: Given): Promise<GivenFile[]> {
    const names = given.flatMap(({ from, copied }) =>
      Object.keys(copied).map((name) => join(basename(from), name)),
    );
    return Promise.all(
      names.map(async (name) => {
        const path = join(this.folderOf(id), name);
        const isShort = await lstat(path).then(
          (stat) => stat.isFile() && stat.size <= MAX_GIVEN_BYTES,
          () => false,
        );
        const text = isShort ? await readFile(path, "utf8") : "\0";
        return { name, text: text.includes("\0") ? null : text };
      }),
    );
  }

  /** Asks for each place whose copy is different now. After that, the job is done. */
  private async offerChanges(job: Job, made: Made, given: Given): Promise<Made | null> {
    for (const { from, copied } of given) {
      if (job.steps.some((step) => step.do === "change" && step.from === from)) continue;
      const changes = await changesIn(from, this.folderOf(job.id), copied);
      if (!Object.values(changes).some((names: string[]) => names.length)) continue;
      job.steps.push({ do: "change", from, ...changes, state: "asking", made });
      job.status = "asking";
      this.save(job);
      return null;
    }
    return made;
  }

  private async change(job: Job, step: ChangeStep, given: Given): Promise<void> {
    const { copied } = given.find(({ from }) => from === step.from)!;
    const folder = this.folderOf(job.id);
    try {
      const now = await changesIn(step.from, folder, copied);
      // Exactly what the user said yes to, and nothing that came later.
      if (
        JSON.stringify([now.added, now.changed, now.removed]) !==
        JSON.stringify([step.added, step.changed, step.removed])
      ) {
        throw new Error("The app’s copy was changed in the meantime, so nothing was put there.");
      }
      const kept = this.keptOf(job.id, step.from);
      await applyChanges(step.from, folder, copied, step, kept, this.parts.toTrash);
      step.state = "done";
    } catch (error) {
      step.state = "refused";
      step.made.result += `\n\nYour own files are as they were. ${(error as Error).message}`;
    }
    this.save(job);
  }

  /**
   * Works out a sum in words and with programs, each time from the start, until
   * enough answers say the same. The two ways go wrong in different places. False
   * if there is nothing to compare, and then it goes the usual way.
   */
  private async workOut(job: Job, task: Task, model: Model, signal: AbortSignal): Promise<boolean> {
    const idea = [task.idea.title, ...task.idea.notes, job.wish].join("\n");
    const tries: { plan: string; answer: string; program: string | null }[] = [];
    let votes: Vote | null = null;
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const words = await inWords(task, job.steps, model, round > 0);
      if (words) tries.push({ plan: words.text, answer: words.answer, program: null });
      signal.throwIfAborted();
      const program = await this.tryProgram(job, task, model, round > 0, signal);
      if (program) tries.push(program);
      votes = vote(
        tries.map(({ answer }) => answer),
        idea,
      );
      const isBoth = new Set(votes?.same.map((index) => tries[index]!.program === null)).size === 2;
      if (votes && votes.same.length >= ENOUGH && isBoth) break;
      // A table or a list of names has no answer in one line.
      if (!votes && round > 0) return false;
    }
    if (!votes) return false;
    const same = votes.same.map((index) => tries[index]!);
    // A program is of more use later, and what it says was calculated.
    const best = same.find(({ program }) => program !== null) ?? same[0]!;
    const file = best.program === null ? "answer.md" : "answer.py";
    const text = best.program ?? `${best.plan}\n`;
    await this.write(this.folderOf(job.id), file, text);
    job.steps.push(
      { do: "plan", text: best.plan, start: false },
      { do: "write", file, text, tried: { all: tries.length, same: same.length } },
    );
    this.save(job);
    return true;
  }

  /** Writes a program from a plan of its own, and runs it in a copy of the folder. Null if it does not work. */
  private async tryProgram(
    job: Job,
    task: Task,
    model: Model,
    boldly: boolean,
    signal: AbortSignal,
  ): Promise<{ plan: string; answer: string; program: string } | null> {
    const plan = await makePlan(task, false, job.steps, model, boldly);
    const steps: JobStep[] = [...job.steps, { do: "plan", text: plan, start: false }];
    const program = await writeWith(task, steps, "answer.py", model, boldly);
    signal.throwIfAborted();
    // None of them goes online, whatever it was told on a web page.
    if (isOnline(program)) return null;
    const place = `${this.folderOf(job.id)}.tried`;
    try {
      await cp(this.folderOf(job.id), place, { recursive: true, verbatimSymlinks: true });
      await this.write(place, "answer.py", program);
      const { output, exitCode } = await this.parts.run("python3 answer.py", place, false, signal);
      signal.throwIfAborted();
      return exitCode === 0 && output ? { plan, answer: output, program } : null;
    } finally {
      await rm(place, { recursive: true, force: true });
    }
  }

  /** A program may have put a link there that leads out of the folder. */
  private async write(folder: string, name: string, text: string): Promise<void> {
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    if ((await realpath(dirname(path))) !== join(await realpath(folder), dirname(name))) {
      throw new Error("A program changed its folder in a way that is not allowed.");
    }
    await rm(path, { recursive: true, force: true });
    await writeFile(path, text, { flag: "wx" });
  }

  private async run(job: Job, step: RunStep, model: Model, signal: AbortSignal): Promise<void> {
    const folder = this.folderOf(job.id);
    if (step.flag) {
      await rm(this.copyOf(job.id), { recursive: true, force: true });
      await cp(folder, this.copyOf(job.id), { recursive: true, verbatimSymlinks: true });
      job.putBack = step.command;
    }
    const { output, exitCode, timedOut } = await this.parts.run(
      step.command,
      folder,
      step.internet,
      signal,
    );
    // The flag for a strange address needs the text as it was.
    if (step.internet) step.addresses = placesIn(output);
    const safe = step.internet ? await withoutOrders(output, model) : output;
    signal.throwIfAborted();
    Object.assign(step, { state: "ran", output: safe, exitCode, timedOut });
    this.save(job);
    if ((await sizeOf(folder)) > MAX_FOLDER_BYTES) {
      throw new Error("It wrote more than 200 MB, so it was stopped.");
    }
  }
}

/**
 * Text from the web could get a job to send away what is in the user's files. So
 * a job that has both asks once, before the first command that could do so.
 */
function leakOf(
  { steps }: Job,
  { command, internet }: { command: string; internet: boolean },
  given: Given,
  written: Map<string, string>,
): Flag | null {
  if (!internet || !given.length) return null;
  if (steps.some((step) => step.do === "run" && step.internet && step.state === "ran")) return null;
  const names = given.map(({ from }) => `“${basename(from)}”`).join(" and ");
  const places = placesIn([command, ...written.values()].join("\n"));
  const where = places.length ? ` It names ${places.join(", ")}.` : "";
  return {
    kind: "leak",
    reason: `It can use the internet, and this job has a copy of ${names}. So something from there could be sent away.${where}`,
  };
}

/** Each website whose address is in a text. */
const placesIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/https?:\/\/([\w.-]+\w)/gi)].map(([, place]) => place!)),
];

/**
 * A page can also tell a job to go somewhere else. So an address that only the
 * web has named, and not the person, is asked about.
 */
function strangerOf(
  { steps }: Job,
  { command, internet }: { command: string; internet: boolean },
  written: Map<string, string>,
  { idea, wish, found }: Task,
): Flag | null {
  if (!internet) return null;
  const own = [idea.title, ...idea.notes, wish].join("\n");
  const ran = steps.filter((step) => step.do === "run" && step.state === "ran") as RunStep[];
  const read = [
    ...placesIn(found.join("\n")),
    ...steps.flatMap((step) => ("addresses" in step ? (step.addresses ?? []) : [])),
  ];
  const does = [command, ...written.values()].join("\n");
  const place = read.find(
    (one) =>
      does.includes(one) &&
      !own.includes(one) &&
      !ran.some(({ flag }) => flag?.reason.includes(one)),
  );
  if (!place) return null;
  const reason = `It names ${place}. That address is from a web page, and not from you.`;
  return { kind: "leak", reason };
}

async function sizeOf(folder: string): Promise<number> {
  const all = await readdir(folder, { recursive: true });
  const stats = await Promise.all(all.map((name) => lstat(join(folder, name)).catch(() => null)));
  return stats.reduce((sum, one) => sum + (one?.size ?? 0), 0);
}
