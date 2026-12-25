import type { DumpResult, Entry } from "@shared/types";
import clsx from "clsx";
import { FileText, Globe, LoaderCircle, MessageCircleQuestionMark } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { textButton } from "../components/buttons";
import { showError } from "../errors";
import { useStore } from "../store";
import Answer from "./Answer";

/** One dump or question, and what became of it. */
const EntryCard = memo(function EntryCard({ entry }: { entry: Entry }) {
  return (
    <li
      data-entry={entry.status}
      className="rounded-card border border-line bg-surface p-3 text-(length:--text)"
    >
      <Text entry={entry} />
      {entry.answer && <Answer entry={entry} />}
      <Outcome entry={entry} />
    </li>
  );
});
export default EntryCard;

/** Word for word. Only the start of a long text is shown at first. */
function Text({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const { current } = text;
    if (current && !open) setCut(current.scrollHeight > current.clientHeight + 1);
  }, [open]);
  return (
    <>
      {entry.source ? (
        <p className="flex items-center gap-1.5 font-medium">
          {entry.address ? (
            <>
              <Globe size={14} className="shrink-0 text-ink-3" />
              <a
                href={entry.address}
                target="_blank"
                rel="noreferrer"
                title={entry.address}
                className="truncate hover:underline"
              >
                {entry.source}
              </a>
            </>
          ) : (
            <>
              <FileText size={14} className="shrink-0 text-ink-3" />
              <span className="truncate">{entry.source}</span>
            </>
          )}
        </p>
      ) : null}
      {(!entry.source || open) && (
        <p
          ref={text}
          className={clsx(
            "[overflow-wrap:anywhere] whitespace-pre-wrap",
            !open && "line-clamp-6",
            entry.source && "mt-2 text-ink-2",
          )}
        >
          {entry.kind === "question" && (
            <MessageCircleQuestionMark size={14} className="mr-1.5 inline text-accent-ink" />
          )}
          {entry.text}
        </p>
      )}
      {(cut || entry.source) && (
        <button
          type="button"
          aria-expanded={open}
          className={clsx(textButton, "-ml-2")}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : entry.source ? "Show its text" : "Show all of it"}
        </button>
      )}
    </>
  );
}

const count = (number: number, one: string, many = `${one}s`) =>
  `${number} ${number === 1 ? one : many}`;

function describe({ added, grown, links }: DumpResult): string {
  return [
    added && `${count(added, "new idea")}`,
    grown && `${count(grown, "idea")} grew`,
    links && `${count(links, "link")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function Outcome({ entry }: { entry: Entry }) {
  const chat = useStore((state) => state.status.chat);
  const { status, kind } = entry;
  if (kind === "question" && status === "done") return null;
  const working = status === "waiting" || status === "working";
  return (
    <div className="mt-2 flex min-h-7 items-center gap-2 text-[12.5px] text-ink-2">
      {working && <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />}
      <span role={status === "error" ? "alert" : "status"} className="min-w-0 flex-1">
        {working && chat.state === "starting"
          ? "Waiting for the model to load"
          : status === "waiting"
            ? "Waiting"
            : status === "working"
              ? kind === "dump"
                ? "Finding ideas…"
                : "Looking through your ideas…"
              : status === "stopped"
                ? "Stopped"
                : status === "undone"
                  ? "Taken out of the graph"
                  : status === "error"
                    ? entry.error
                    : entry.result && describe(entry.result)}
      </span>
      {working ? (
        <button
          type="button"
          className={textButton}
          onClick={() => void window.brain.stopEntry(entry.id).catch(showError)}
        >
          Stop
        </button>
      ) : status === "done" ? (
        <button type="button" className={textButton} onClick={() => void undo(entry.id)}>
          Undo
        </button>
      ) : (
        <button
          type="button"
          className={textButton}
          onClick={() => void window.brain.retryEntry(entry.id).catch(showError)}
        >
          {status === "undone" ? "Add again" : "Try again"}
        </button>
      )}
    </div>
  );
}

async function undo(id: string): Promise<void> {
  try {
    const left = await window.brain.undoDump(id);
    if (left) {
      toast(
        `${count(left, "idea")} stayed, because you changed ${left === 1 ? "it" : "them"} or another dump has ${left === 1 ? "it" : "them"} too.`,
      );
    }
  } catch (error) {
    showError(error);
  }
}
