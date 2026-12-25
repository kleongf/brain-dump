import type { DumpResult, Entry } from "@shared/types";
import { FileText, LoaderCircle, MessageCircleQuestionMark } from "lucide-react";
import { toast } from "sonner";
import { textButton } from "../components/buttons";
import { showError } from "../errors";
import { openNode, useStore } from "../store";

/** One dump or question, and what became of it. */
export default function EntryCard({ entry }: { entry: Entry }) {
  const question = entry.kind === "question";
  return (
    <li
      data-entry={entry.status}
      className="rounded-card border border-line bg-surface p-3 text-(length:--text)"
    >
      {entry.source ? (
        <p className="flex items-center gap-1.5 font-medium">
          <FileText size={14} className="shrink-0 text-ink-3" />
          <span className="truncate">{entry.source}</span>
        </p>
      ) : (
        <p className="line-clamp-6 [overflow-wrap:anywhere] whitespace-pre-wrap">
          {question && (
            <MessageCircleQuestionMark size={14} className="mr-1.5 inline text-accent-ink" />
          )}
          {entry.text}
        </p>
      )}
      {entry.answer && <Answer entry={entry} />}
      <Outcome entry={entry} />
    </li>
  );
}

/** The answer names ideas as [1], which become buttons. */
function Answer({ entry }: { entry: Entry }) {
  const nodes = useStore((state) => state.graph.nodes);
  return (
    <p className="answer mt-2 border-t border-line pt-2 whitespace-pre-wrap">
      {entry.answer.split(/(\[\d+\])/).map((part, index) => {
        const number = /^\[(\d+)\]$/.exec(part)?.[1];
        const node = nodes.find(({ id }) => id === entry.found[Number(number) - 1]);
        if (!number) return part;
        if (!node) return null;
        return (
          <button
            key={index}
            type="button"
            aria-label={`${number}: ${node.title}`}
            title={node.title}
            onClick={() => openNode(node.id)}
            className="mx-0.5 rounded-chip bg-accent-tint px-1.5 text-[11.5px] font-medium text-accent-ink"
          >
            {number}
          </button>
        );
      })}
    </p>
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
