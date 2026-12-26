import { Dialog } from "@base-ui/react/dialog";
import type { Job, JobStep } from "@shared/types";
import clsx from "clsx";
import {
  FilePen,
  Files,
  FileText,
  Globe,
  ListOrdered,
  LoaderCircle,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { textButton } from "../components/buttons";
import { showError } from "../errors";
import { openNode, setJobsOpen, useStore } from "../store";
import { count } from "./Looking";

const openedAt = Date.now();

/** One line about what is being made. What waits for the user comes first. */
export function MakeLine() {
  const { jobs } = useStore((state) => state.making);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const asking = jobs.filter(({ status }) => status === "asking").length;
  const now = jobs.find(({ status }) => status === "working");
  const news = jobs.filter(
    ({ id, madeId, createdAt }) => madeId && createdAt >= openedAt && !seen.has(id),
  ).length;
  const line = asking ? (
    <span className="truncate font-medium text-ink">
      {asking === 1 ? "1 job needs your OK" : `${asking} jobs need your OK`}
    </span>
  ) : now ? (
    <>
      <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />
      <span className="truncate">Making something for “{now.title}”</span>
    </>
  ) : news ? (
    <span className="truncate">Made {count(news, "thing")}</span>
  ) : (
    jobs.length > 0 && (
      <span className="truncate text-ink-3">
        {jobs.some(({ madeId }) => madeId) ? "Made by the app" : "Nothing was made so far"}
      </span>
    )
  );
  return (
    <>
      <div className="px-5 text-[12.5px] text-ink-2">
        {line && (
          <div className="flex items-center gap-2 pb-2">
            <div role="status" className="flex min-w-0 flex-1 items-center gap-2">
              {line}
            </div>
            <button
              type="button"
              aria-label="Show what was made"
              onClick={() => {
                setSeen(new Set(jobs.map(({ id }) => id)));
                setJobsOpen(true);
              }}
              className={`${textButton} -my-1`}
            >
              Show
            </button>
          </div>
        )}
      </div>
      <JobsDialog />
    </>
  );
}

function JobsDialog() {
  const open = useStore((state) => state.jobsOpen);
  const jobs = useStore((state) => state.making.jobs);
  return (
    <Dialog.Root open={open} onOpenChange={setJobsOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-4rem)] w-140 max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-window bg-surface text-ink shadow-overlay outline-none">
          <header className="flex items-start gap-3 p-5 pb-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[15px] font-semibold">Made by the app</Dialog.Title>
              <Dialog.Description className="text-[12.5px] text-ink-3">
                Everything it made in this space, with each command that it ran.
              </Dialog.Description>
            </div>
            <Dialog.Close className="h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover">
              Done
            </Dialog.Close>
          </header>
          <ul
            aria-label="Made by the app"
            // It scrolls, so the keyboard has to get to it.
            tabIndex={0}
            className="min-h-0 divide-y divide-line overflow-y-auto border-t border-line px-5"
          >
            {jobs.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
            {!jobs.length && <li className="py-4 text-[13px] text-ink-2">Nothing yet.</li>}
          </ul>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function JobRow({ job }: { job: Job }) {
  const { nodeId, madeId, title, wish } = job;
  const goTo = madeId ?? nodeId;
  return (
    <li className="flex flex-col gap-1.5 py-3 text-[13px]">
      <div>
        {goTo ? (
          <button
            type="button"
            onClick={() => {
              setJobsOpen(false);
              openNode(goTo);
            }}
            className="max-w-full truncate text-left font-medium hover:underline"
          >
            {title}
          </button>
        ) : (
          <p className="truncate font-medium">{title}</p>
        )}
        {wish && <p className="text-[12.5px] text-ink-3">You asked for: {wish}</p>}
        <p className="text-[12.5px] text-ink-2">{outcome(job)}</p>
      </div>
      <Steps job={job} />
      <JobButtons job={job} />
    </li>
  );
}

export function outcome({ status, error }: Job): string {
  switch (status) {
    case "waiting":
      return "Waiting for its turn";
    case "working":
      return "Making something…";
    case "asking":
      return "Needs your OK";
    case "done":
      return "Done";
    case "stopped":
      return "Stopped";
    case "undone":
      return "Undone";
    case "error":
      return error ?? "This did not work.";
  }
}

/** What can be done with a job as it is now. */
export function JobButtons({ job }: { job: Job }) {
  const { id, status, steps, putBack } = job;
  const does = (work: Promise<void>) => void work.catch(showError);
  const { brain } = window;
  if (status === "waiting" || status === "working") {
    return (
      <div className="-ml-2">
        <button type="button" onClick={() => does(brain.stopJob(id))} className={textButton}>
          Stop
        </button>
      </div>
    );
  }
  if (status === "asking" || status === "undone" || !steps.length) return null;
  return (
    <div className="-ml-2 flex flex-wrap">
      <button type="button" onClick={() => does(brain.showFiles(id))} className={textButton}>
        Show files
      </button>
      {putBack && (
        <button
          type="button"
          title={`As they were before “${putBack}”`}
          onClick={() => does(brain.putFilesBack(id))}
          className={textButton}
        >
          Put files back
        </button>
      )}
      <button
        type="button"
        title="Takes it out of the graph. Its files go to the Trash."
        onClick={() => does(brain.undoJob(id))}
        className={textButton}
      >
        Undo
      </button>
    </div>
  );
}

/** Every file that was written and every command, and what came out. */
export function Steps({ job }: { job: Job }) {
  if (!job.steps.length) return null;
  return (
    <ol aria-label="Steps" className="flex flex-col gap-1.5">
      {job.steps.map((step, index) => (
        // They are only ever added to.
        <li key={index}>
          {isAsking(job, step) ? (
            step.do === "run" ? (
              <Question job={job} step={step} />
            ) : (
              <Changes job={job} step={step} />
            )
          ) : (
            <Step step={step} />
          )}
        </li>
      ))}
    </ol>
  );
}

type RunStep = Extract<JobStep, { do: "run" }>;
type ChangeStep = Extract<JobStep, { do: "change" }>;

const isAsking = (job: Job, step: JobStep): step is RunStep | ChangeStep =>
  job.status === "asking" && (step.do === "run" || step.do === "change") && step.state === "asking";

/** A place in the user's home folder, as people write it. */
const short = (path: string) => path.replace(/^\/(Users|home)\/[^/]+\//, "~/");

const listOf = ({ from, added, changed, removed }: ChangeStep) =>
  Object.entries({ Changes: changed, Adds: added, Deletes: removed })
    .flatMap(([what, names]) => names.map((name) => `${what} ${name || from.split("/").at(-1)}`))
    .join("\n");

const CHANGED = {
  asking: "Not changed",
  allowed: "Changing",
  done: "Changed",
  refused: "Not changed",
};

const code =
  "max-h-60 overflow-auto rounded-control bg-field px-2.5 py-1.5 font-mono text-[12px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]";

function shown(step: JobStep) {
  switch (step.do) {
    case "plan":
      return { icon: ListOrdered, name: "Plan", note: null, label: "In the plan", text: step.text };
    case "write":
      return {
        icon: FileText,
        name: step.file,
        note: step.tried ? `${step.tried.same} of ${step.tried.all} answers agree` : null,
        label: `In ${step.file}`,
        text: step.text,
      };
    case "run":
      return {
        icon: SquareTerminal,
        name: step.command,
        note: endOf(step),
        label: "It printed",
        text: step.output,
      };
    case "open":
      return {
        icon: Globe,
        name: `Opened ${step.address}`,
        note: step.text ? null : "Did not work",
        label: "What it read",
        text: step.text,
      };
    case "copy":
      return {
        icon: Files,
        name: `Copied ${short(step.from)}`,
        note: count(step.files, "file"),
        label: "About the copy",
        text: "The app works on this copy, without passwords and keys. It asks before it changes your own files.",
      };
    case "change":
      return {
        icon: FilePen,
        name: short(step.from),
        note: CHANGED[step.state],
        label: "What it wanted to change",
        text: listOf(step),
      };
  }
}

function Step({ step }: { step: JobStep }) {
  const { icon: Icon, name, note, label, text } = shown(step);
  return (
    <details className="group/step">
      <summary className="flex cursor-pointer items-start gap-1.5 rounded-control text-[12.5px] text-ink-2 hover:text-ink">
        <Icon size={13} className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="font-mono text-[12px] [overflow-wrap:anywhere]">{name}</span>
          {note && <span className="ml-2 text-ink-3">{note}</span>}
        </span>
      </summary>
      {/* It may scroll, so the keyboard has to get to it. */}
      <pre tabIndex={0} aria-label={label} className={`${code} mt-1`}>
        {text || "Nothing"}
      </pre>
    </details>
  );
}

function endOf({ state, exitCode, timedOut, internet }: RunStep): string | null {
  if (state === "refused") return "You said no";
  if (state !== "ran") return state === "allowed" ? "Running" : "Did not run";
  if (timedOut) return "Took too long";
  if (exitCode !== 0) return "Did not work";
  return internet ? "Used the internet" : null;
}

/** A command that waits for the user. */
function Question({ job, step }: { job: Job; step: RunStep }) {
  const { command, flag, internet } = step;
  const isDangerous = flag !== null && flag.kind !== "unknown";
  const answer = (allow: boolean) => void window.brain.answerJob(job.id, allow).catch(showError);
  return (
    <div
      role="group"
      aria-label="May this command run?"
      className="rounded-card border border-line p-3"
    >
      <p className="mb-1.5 text-[13px] font-medium">May this command run?</p>
      <pre tabIndex={0} aria-label="Command" className={code}>
        {command}
      </pre>
      <p
        className={clsx(
          "mt-1.5 flex items-start gap-1.5 text-[12.5px]",
          isDangerous ? "text-red-ink" : "text-ink-3",
        )}
      >
        {isDangerous && <TriangleAlert size={13} className="mt-0.5 shrink-0" />}
        {flag?.reason ??
          (internet
            ? "It can use the internet, and only the files in its own folder."
            : "It can only reach its own folder, and not the internet.")}
      </p>
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => answer(true)}
          className="h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover"
        >
          Run it
        </button>
        <button type="button" onClick={() => answer(false)} className={`${textButton} h-8`}>
          Don’t, and stop
        </button>
      </div>
    </div>
  );
}

/** What the app wants to change in the user's own files. */
function Changes({ job, step }: { job: Job; step: ChangeStep }) {
  const answer = (allow: boolean) => void window.brain.answerJob(job.id, allow).catch(showError);
  return (
    <div
      role="group"
      aria-label="May the app change your files?"
      className="rounded-card border border-line p-3"
    >
      <p className="mb-1.5 text-[13px] font-medium">May the app change your files?</p>
      <p className="mb-1.5 text-[12.5px] text-ink-2 [overflow-wrap:anywhere]">
        In {short(step.from)}
      </p>
      <pre tabIndex={0} aria-label="Changes" className={code}>
        {listOf(step)}
      </pre>
      <p className="mt-1.5 text-[12.5px] text-ink-3">
        The new versions are in the app’s own copy. Undo puts the old ones back.
      </p>
      <div className="mt-2.5 -ml-2 flex flex-wrap gap-y-2">
        <button
          type="button"
          onClick={() => answer(true)}
          className="ml-2 h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover"
        >
          Change them
        </button>
        <button type="button" onClick={() => answer(false)} className={`${textButton} h-8`}>
          Don’t
        </button>
        <button
          type="button"
          onClick={() => void window.brain.showFiles(job.id).catch(showError)}
          className={`${textButton} h-8`}
        >
          Show the copy
        </button>
      </div>
    </div>
  );
}
