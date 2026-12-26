import { existsSync } from "node:fs";
import { cp, lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Entry, Job, JobStep, Making, SpaceId } from "@shared/types";
import { seenOf, textOf } from "./brain";
import type { BrainStore } from "./db";
import { judgeCommand } from "./make/judge";
import type { Ran } from "./make/run";
import {
  checkedResult,
  filesOf,
  isWorthMaking,
  looksRight,
  makePlan,
  type Maker as Model,
  MAX_PLANS,
  MAX_STEPS,
  nextStep,
  writeFile as writeWith,
} from "./make/steps";

export interface MakerParts {
  /** Off in most tests, as looking things up is. */
  byItself: boolean;
  store: BrainStore;
  /** Each job gets a folder of its own in here. */
  folder: string;
  model: (signal: AbortSignal) => Model;
  run: (command: string, folder: string, signal: AbortSignal) => Promise<Ran>;
  /** Rather than deleting them for good. */
  toTrash: (path: string) => Promise<void>;
  onMaking: (spaceId: SpaceId) => void;
  onGraph: (spaceId: SpaceId) => void;
  log: (line: string) => void;
}

type RunStep = Extract<JobStep, { do: "run" }>;

/** More than this is a mistake in the program. */
const MAX_FOLDER_BYTES = 200_000_000;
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
    if (job?.status !== "asking" || step?.do !== "run") return;
    step.state = allow ? "allowed" : "refused";
    this.save({ ...job, status: allow ? "waiting" : "stopped" });
    if (allow) this.start();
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
        const job = this.parts.store.nextJob();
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
        store.finishJob(job.id, finished.title, finished.result);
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
  private async goOn(
    job: Job,
    signal: AbortSignal,
  ): Promise<{ title: string; result: string } | null> {
    const { store, model: modelFor } = this.parts;
    const node = store.getNode(job.nodeId!)!;
    const idea = seenOf(node);
    const model = modelFor(signal);
    const folder = this.folderOf(job.id);
    if (!job.steps.length) {
      if (job.alone && !(await isWorthMaking(idea, model))) {
        signal.throwIfAborted();
        store.deleteJob(job.id);
        return null;
      }
      await mkdir(folder, { recursive: true });
    }
    const plan = async () => {
      const text = await makePlan(idea, job.wish, job.steps, model);
      signal.throwIfAborted();
      job.steps.push({ do: "plan", text });
      this.save(job);
    };
    if (!job.steps.length) await plan();
    for (;;) {
      signal.throwIfAborted();
      const last = job.steps.at(-1);
      if (last?.do === "run" && last.state === "allowed") {
        await this.run(job, last, signal);
        continue;
      }
      if (job.steps.length >= MAX_STEPS) {
        throw new Error(`It did not work out in ${MAX_STEPS} steps.`);
      }
      const next = await nextStep(idea, job.wish, job.steps, model);
      if (next.do === "finish") {
        const plans = job.steps.filter((step) => step.do === "plan").length;
        const right = await looksRight(idea, job.wish, job.steps, model);
        if (!right && plans < MAX_PLANS) {
          await plan();
          continue;
        }
        const output = last?.do === "run" ? last.output : "";
        const result = await checkedResult(next.result, output, model);
        const doubt = right ? "" : "\n\nThis may not be right, so look at how it was made.";
        return { title: next.title, result: `${result}${doubt}` };
      }
      if (next.do === "write") {
        const text = await writeWith(idea, job.wish, job.steps, next.file, model);
        signal.throwIfAborted();
        await this.write(join(folder, next.file), text);
        job.steps.push({ do: "write", file: next.file, text });
        this.save(job);
        continue;
      }
      const place = { folder, written: filesOf(job.steps) };
      const flag = judgeCommand(next.command, place, next.destructive);
      // Text from the web may hold instructions, so there Auto does not count.
      const free = store.getMaking(node.spaceId).auto && !store.isFromElsewhere(node.id);
      const asks = flag !== null || !free;
      job.steps.push({
        do: "run",
        command: next.command,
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

  /** A program may have put a link there that leads out of the folder. */
  private async write(path: string, text: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
    await writeFile(path, text, { flag: "wx" });
  }

  private async run(job: Job, step: RunStep, signal: AbortSignal): Promise<void> {
    const folder = this.folderOf(job.id);
    if (step.flag) {
      await rm(this.copyOf(job.id), { recursive: true, force: true });
      await cp(folder, this.copyOf(job.id), { recursive: true, verbatimSymlinks: true });
      job.putBack = step.command;
    }
    const { output, exitCode, timedOut } = await this.parts.run(step.command, folder, signal);
    Object.assign(step, { state: "ran", output, exitCode, timedOut });
    this.save(job);
    if ((await sizeOf(folder)) > MAX_FOLDER_BYTES) {
      throw new Error("It wrote more than 200 MB, so it was stopped.");
    }
  }
}

async function sizeOf(folder: string): Promise<number> {
  const all = await readdir(folder, { recursive: true });
  const stats = await Promise.all(all.map((name) => lstat(join(folder, name)).catch(() => null)));
  return stats.reduce((sum, one) => sum + (one?.size ?? 0), 0);
}
