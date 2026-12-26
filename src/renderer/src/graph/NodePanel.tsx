import type { GraphNode, NodeChanges, NodeKind, Passage } from "@shared/types";
import { ExternalLink, FolderInput, Plus, Trash2, Unlink, X } from "lucide-react";
import { useEffect, useState } from "react";
import { smallButton, textButton } from "../components/buttons";
import DeleteDialog, { type Question } from "../components/DeleteDialog";
import KindMark, { KIND_NAMES } from "../components/KindMark";
import { Choices } from "../components/SettingControls";
import { showError } from "../errors";
import MoveMenu from "../spaces/MoveMenu";
import { openNode, useStore } from "../store";
import { EditableText, TextBox } from "./EditableText";
import Findings from "./Findings";
import LinkPicker from "./LinkPicker";
import { MadeFor, MadeWith } from "./Made";

/** Everything about the open idea. */
export default function NodePanel() {
  const node = useStore(({ graph, nodeId }) => graph.nodes.find(({ id }) => id === nodeId));
  return node ? <Panel key={node.id} node={node} /> : null;
}

const footButton =
  "flex h-7 items-center gap-1.5 rounded-control px-2 text-[12.5px] text-ink-3 hover:bg-hover";
const heading = "mb-1 text-[12px] font-medium text-ink-3";

const change = (id: string, changes: NodeChanges) =>
  void window.brain.updateNode(id, changes).catch(showError);

function Panel({ node }: { node: GraphNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  /** The person thought of it, and no file or program. */
  const isOwn = node.kind !== "source" && node.kind !== "made";
  return (
    <aside
      aria-label={node.title}
      onKeyDown={(event) => {
        // While the dialog or the menu is open, Escape is for them.
        if (event.key !== "Escape" || question || event.defaultPrevented) return;
        if (!event.currentTarget.contains(event.target as Node)) return;
        close(node.id);
      }}
      className="panel-in absolute top-13 right-3 bottom-3 flex w-80 flex-col gap-4 overflow-y-auto rounded-window bg-surface p-4 shadow-overlay"
    >
      <header>
        <div className="flex items-start gap-2">
          <span className="mt-1.5">
            <KindMark kind={node.kind} address={node.address} />
          </span>
          <h2 className="min-w-0 flex-1 px-1.5 text-[15px] font-semibold">
            <EditableText
              value={node.title}
              label="Name of the idea"
              limit={200}
              onSave={(title) => title && change(node.id, { title })}
            />
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => close(node.id)}
            className="flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>
        {isOwn && <Kind node={node} />}
        {node.address && (
          <a
            href={node.address}
            target="_blank"
            rel="noreferrer"
            title={node.address}
            className="ml-7.5 inline-flex max-w-full items-center gap-1 text-[12.5px] text-accent-ink hover:underline"
          >
            <span className="truncate">{new URL(node.address).hostname}</span>
            <ExternalLink size={12} className="shrink-0" />
          </a>
        )}
      </header>
      <Notes node={node} />
      {node.kind === "made" && <MadeWith node={node} />}
      {isOwn && <Findings node={node} />}
      {isOwn && <MadeFor node={node} />}
      <Links node={node} />
      <Passages node={node} />
      <footer className="mt-auto flex gap-1">
        <MoveMenu
          nodeIds={[node.id]}
          trigger={
            <button type="button" className={`${footButton} hover:text-ink`}>
              <FolderInput size={13} /> Move to…
            </button>
          }
        />
        <button
          type="button"
          onClick={() =>
            setQuestion({
              title: "Delete this idea?",
              text: `“${node.title}” goes away with its notes and links. What you wrote stays in the history.`,
              action: () => void window.brain.deleteNode(node.id).catch(showError),
            })
          }
          className={`${footButton} hover:text-red-ink`}
        >
          <Trash2 size={13} /> Delete idea
        </button>
      </footer>
      <DeleteDialog question={question} onClose={() => setQuestion(null)} />
    </aside>
  );
}

/** Goes back to the idea's mark, where the keyboard may have come from. */
function close(id: string): void {
  openNode(null);
  const title = document.querySelector<HTMLElement>(`[data-idea="${id}"]`);
  title?.focus({ preventScroll: true });
}

const KINDS = (["idea", "question", "todo"] satisfies NodeKind[]).map((value) => ({
  value,
  label: KIND_NAMES[value],
  title: "",
}));

function Kind({ node }: { node: GraphNode }) {
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <Choices
        label="Kind of idea"
        value={node.kind as (typeof KINDS)[number]["value"]}
        choices={KINDS}
        onChange={(kind) => change(node.id, { kind })}
      />
      {node.kind === "todo" && (
        <div className="flex w-full items-center gap-4 text-[13px]">
          <label className="flex items-center gap-2">
            <DoneBox node={node} />
            Done
          </label>
          <label className="flex items-center gap-2 text-ink-2">
            Due
            <input
              type="date"
              key={node.due}
              defaultValue={node.due ?? ""}
              onChange={({ target }) => {
                // While a year is typed, it is 0002 at first.
                if (target.value && target.value < "2000") return;
                if (!target.validity.badInput) change(node.id, { due: target.value || null });
              }}
              className="h-7 rounded-control bg-field px-2 text-ink"
            />
          </label>
        </div>
      )}
    </div>
  );
}

function DoneBox({ node }: { node: GraphNode }) {
  const [done, setDone] = useState(node.done);
  const [saved, setSaved] = useState(node.done);
  // It can also be checked off in the list.
  if (saved !== node.done) {
    setSaved(node.done);
    setDone(node.done);
  }
  return (
    <input
      type="checkbox"
      checked={done}
      onChange={({ target }) => {
        // Otherwise it would spring back until it is saved.
        setDone(target.checked);
        window.brain.updateNode(node.id, { done: target.checked }).catch((error: unknown) => {
          setDone(node.done);
          showError(error);
        });
      }}
      className="size-4 accent-(--accent-fill)"
    />
  );
}

function Notes({ node }: { node: GraphNode }) {
  const [adding, setAdding] = useState(0);
  const { notes } = node;
  return (
    <section>
      <ul aria-label="Notes" className="flex flex-col gap-0.5 text-(length:--text)">
        {notes.map((note) => (
          <li key={note.id} className="group flex items-start gap-1">
            <span aria-hidden className="mt-2.5 mr-2.5 size-1 shrink-0 rounded-full bg-ink-3" />
            <span className="min-w-0 flex-1">
              <EditableText
                value={note.text}
                label="Note"
                limit={5000}
                onSave={(text) =>
                  change(node.id, {
                    notes: notes.map((old) => (old.id === note.id ? { id: old.id, text } : old)),
                  })
                }
              />
            </span>
            <button
              type="button"
              aria-label="Remove note"
              title="Remove note"
              onClick={() => change(node.id, { notes: notes.filter(({ id }) => id !== note.id) })}
              className={smallButton}
            >
              <X size={13} />
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="mt-1 pl-4 text-(length:--text)">
          <TextBox
            // A fresh box after each note, to go on with the next.
            key={adding}
            label="New note"
            placeholder="New note"
            limit={5000}
            onDone={(text, byKey) => {
              setAdding(text && byKey ? adding + 1 : 0);
              if (text) change(node.id, { notes: [...notes, { text }] });
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(1)}
          className={`${textButton} mt-1 -ml-2 flex items-center gap-1.5`}
        >
          <Plus size={13} /> Add a note
        </button>
      )}
    </section>
  );
}

function Links({ node }: { node: GraphNode }) {
  const { nodes, edges } = useStore((state) => state.graph);
  const links = edges.flatMap((edge) => {
    if (edge.a !== node.id && edge.b !== node.id) return [];
    const other = nodes.find(({ id }) => id === (edge.a === node.id ? edge.b : edge.a));
    return other ? [{ edge, other }] : [];
  });
  const linked = new Set([node.id, ...links.map(({ other }) => other.id)]);
  return (
    <section className="border-t border-line pt-3">
      {links.length > 0 && (
        <ul aria-label="Linked ideas" className="-mx-2 mb-1 flex flex-col gap-1">
          {links.map(({ edge, other }) => (
            <li
              key={edge.id}
              className="group flex items-start gap-1 rounded-control pr-1 hover:bg-hover"
            >
              <button
                type="button"
                onClick={() => openNode(other.id)}
                className="min-w-0 flex-1 rounded-control px-2 py-1 text-left text-[13px]"
              >
                <span className="font-medium">{other.title}</span>
                <span className="block text-[12px] text-ink-3">{edge.reason}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove link to ${other.title}`}
                title="Remove link"
                onClick={() => void window.brain.deleteEdge(edge.id).catch(showError)}
                className={`${smallButton} mt-1`}
              >
                <Unlink size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <LinkPicker node={node} others={nodes.filter(({ id }) => !linked.has(id))} />
    </section>
  );
}

/** The person's own words, which the idea was made from. */
function Passages({ node }: { node: GraphNode }) {
  const [passages, setPassages] = useState<Passage[]>([]);
  useEffect(() => {
    let current = true;
    window.brain.getPassages(node.id).then((found) => current && setPassages(found), showError);
    return () => {
      current = false;
    };
  }, [node.id, node.mentions]);
  if (!passages.length) return null;
  return (
    <section className="border-t border-line pt-3">
      <h3 className={heading}>In your words</h3>
      <ul aria-label="In your words" className="flex flex-col gap-1.5">
        {passages.map(({ entryId, start, text }) => (
          <li
            key={`${entryId}-${start}`}
            className="border-l-2 border-line-strong pl-2.5 text-[13px] whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]"
          >
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}
