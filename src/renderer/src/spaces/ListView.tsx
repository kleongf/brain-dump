import { Checkbox } from "@base-ui/react/checkbox";
import { dayOf } from "@shared/days";
import type { GraphNode, NodeKind } from "@shared/types";
import clsx from "clsx";
import { Check, Link2, ListChecks, Search } from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { textButton } from "../components/buttons";
import KindMark from "../components/KindMark";
import { Choices } from "../components/SettingControls";
import { showError } from "../errors";
import { exportIdeas, openNode, useStore } from "../store";
import DueMenu from "./DueMenu";
import { groupIdeas, hasWords } from "./groups";
import { dragIdeas } from "./move";
import MoveMenu from "./MoveMenu";

/** How many rows are made at once. */
const ROWS = 50;
/** So many are there from the start. Those further down come as somebody scrolls there. */
const ROWS_AT_FIRST = 200;
/** Of a row, in pixels. */
const ROW_HEIGHT = 32;

/** The ideas from top to bottom: what is to do first, then topic by topic. */
export default function ListView() {
  const graph = useStore((state) => state.graph);
  const panelOpen = useStore((state) => state.nodeId !== null);
  const [kind, setKind] = useState<NodeKind | "all">("all");
  const [filter, setFilter] = useState("");
  const words = useDeferredValue(filter.trim());
  /** Null while a click opens an idea instead of selecting it. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);

  const today = dayOf(new Date());
  const groups = useMemo(() => groupIdeas(graph, kind, today), [graph, kind, today]);
  const linkCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of graph.edges.flatMap(({ a, b }) => [a, b])) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [graph]);
  const shown = useMemo(() => {
    let above = 0;
    return groups.flatMap(({ name, nodes: all }) => {
      const nodes = all.filter((node) => hasWords(node, words));
      const pieces = inPieces(nodes).map((piece) => {
        above += piece.length;
        return { piece, atOnce: above <= ROWS_AT_FIRST };
      });
      return nodes.length ? [{ name, nodes, pieces }] : [];
    });
  }, [groups, words]);
  // Ideas can be moved or deleted while they are selected.
  const selected = useMemo(
    () => picked && graph.nodes.map(({ id }) => id).filter((id) => picked.has(id)),
    [graph, picked],
  );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };

  return (
    <div
      className={clsx("flex h-full flex-col pt-13", panelOpen && "pr-84")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) setPicked(null);
      }}
    >
      <div className="flex flex-wrap items-center gap-2 px-6 pb-3">
        <label className="flex h-7 min-w-32 flex-1 items-center gap-2 rounded-[9px] bg-field px-2.5 text-ink-3 focus-within:shadow-[0_0_0_2px_var(--accent)]">
          <Search size={13} />
          <input
            type="search"
            aria-label="Filter the list"
            placeholder="Filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <Choices
          label="Show"
          value={kind}
          onChange={setKind}
          choices={[
            { value: "all", label: "All" },
            { value: "todo", label: "Todos" },
            { value: "question", label: "Questions" },
            { value: "source", label: "Sources" },
            { value: "made", label: "Made" },
          ]}
        />
        <button
          type="button"
          aria-pressed={selected !== null}
          title="Select ideas to move or export them (⌘ click)"
          onClick={() => setPicked(selected ? null : new Set())}
          className="flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink aria-pressed:bg-accent-tint aria-pressed:text-accent-ink"
        >
          <ListChecks size={14} />
          Select
        </button>
      </div>
      <div role="region" aria-label="List" className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {shown.map(({ name, nodes, pieces }, index) => (
          <section key={`${index} ${name}`} aria-label={name} className="mb-5">
            <h2 className="flex items-baseline gap-2 px-2 pb-1 text-[12px] font-medium text-ink-3">
              <span className="truncate">{name}</span>
              <span className="tabular-nums">{nodes.length}</span>
            </h2>
            <ul>
              {pieces.map(({ piece, atOnce }, index) => (
                <Rows key={index} count={piece.length} atOnce={atOnce}>
                  {() =>
                    piece.map((node) => (
                      <Idea
                        key={node.id}
                        node={node}
                        links={linkCounts.get(node.id) ?? 0}
                        today={today}
                        selected={picked && picked.has(node.id)}
                        onClick={(event) => {
                          if (selected || event.metaKey) toggle(node.id);
                          else openNode(node.id);
                        }}
                        dragged={selected && picked?.has(node.id) ? selected : [node.id]}
                      />
                    ))
                  }
                </Rows>
              ))}
            </ul>
          </section>
        ))}
        {!shown.length && (
          <p className="px-2 pt-6 text-center text-[13px] text-ink-2">
            {graph.nodes.length ? "Nothing here matches." : "No ideas yet."}
          </p>
        )}
      </div>
      {selected && (
        <div
          role="toolbar"
          aria-label="Selected ideas"
          className="flex items-center gap-1 border-t border-line bg-surface px-5 py-2"
        >
          <p role="status" className="flex-1 text-[13px] font-medium">
            {selected.length} selected
          </p>
          <button
            type="button"
            className={textButton}
            onClick={() =>
              setPicked(new Set(shown.flatMap(({ nodes }) => nodes.map(({ id }) => id))))
            }
          >
            Select all
          </button>
          <MoveMenu
            nodeIds={selected}
            trigger={
              <button
                type="button"
                disabled={!selected.length}
                className={`${textButton} disabled:opacity-50`}
              >
                Move to…
              </button>
            }
          />
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => exportIdeas(selected)}
            className={`${textButton} disabled:opacity-50`}
          >
            Export…
          </button>
          <button type="button" className={textButton} onClick={() => setPicked(null)}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}

function inPieces(nodes: GraphNode[]): GraphNode[][] {
  return Array.from({ length: Math.ceil(nodes.length / ROWS) }, (_, index) =>
    nodes.slice(index * ROWS, (index + 1) * ROWS),
  );
}

/** Leaves room for some rows, and makes them when they are about to come into view. */
function Rows({
  count,
  atOnce,
  children,
}: {
  count: number;
  atOnce: boolean;
  children: () => ReactNode;
}) {
  const [near, setNear] = useState(false);
  const room = useRef<HTMLLIElement>(null);
  const there = atOnce || near;
  useEffect(() => {
    if (there) return;
    const watcher = new IntersectionObserver(
      (seen) => {
        if (seen.some(({ isIntersecting }) => isIntersecting)) setNear(true);
      },
      { root: room.current!.closest("[role=region]"), rootMargin: "1500px" },
    );
    watcher.observe(room.current!);
    return () => watcher.disconnect();
  }, [there]);
  return there ? children() : <li ref={room} aria-hidden style={{ height: count * ROW_HEIGHT }} />;
}

function Idea({
  node,
  links,
  today,
  selected,
  dragged,
  onClick,
}: {
  node: GraphNode;
  links: number;
  today: string;
  /** Null while nothing can be selected. */
  selected: boolean | null;
  /** What moves when this is dragged. */
  dragged: string[];
  onClick: (event: MouseEvent) => void;
}) {
  const open = useStore((state) => state.nodeId === node.id);
  const lit = useStore((state) => state.lit.includes(node.id));
  const todo = node.kind === "todo";
  return (
    <li
      draggable
      onDragStart={(event) => dragIdeas(event, dragged)}
      className={clsx(
        "group flex min-h-8 items-center gap-2 rounded-control pr-1 pl-2 [contain-intrinsic-size:auto_32px] [content-visibility:auto]",
        selected || open ? "bg-accent-tint" : "hover:bg-hover",
      )}
    >
      {todo && selected === null ? (
        <Checkbox.Root
          aria-label={`Done: ${node.title}`}
          checked={node.done}
          onCheckedChange={(done) =>
            void window.brain.updateNode(node.id, { done }).catch(showError)
          }
          style={{ borderColor: "currentColor" }}
          className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] text-ink-3 hover:text-ink data-checked:bg-accent-fill data-checked:text-accent-fill"
        >
          <Checkbox.Indicator className="text-on-accent">
            <Check size={12} strokeWidth={3} />
          </Checkbox.Indicator>
        </Checkbox.Root>
      ) : (
        <span className="flex w-4 shrink-0 justify-center">
          <KindMark kind={node.kind} address={node.address} />
        </span>
      )}
      <button
        type="button"
        aria-pressed={selected ?? open}
        data-lit={lit}
        onClick={onClick}
        className="flex min-w-0 flex-1 items-baseline gap-2 py-1.5 text-left text-[13.5px]"
      >
        <span
          className={clsx(
            "max-w-full shrink-0 truncate",
            node.done && todo && "text-ink-3 line-through",
            lit && "font-semibold text-accent-ink",
          )}
        >
          {node.title}
        </span>
        <span aria-hidden className="min-w-0 flex-1 truncate text-[12.5px] text-ink-3">
          {node.notes[0]?.text}
        </span>
      </button>
      {todo && <DueMenu node={node} today={today} />}
      {links > 0 ? (
        <span
          title={links === 1 ? "1 link" : `${links} links`}
          className="flex min-w-8 shrink-0 items-center gap-1 text-[12px] text-ink-3 tabular-nums"
        >
          <Link2 size={12} aria-hidden />
          {links}
        </span>
      ) : (
        <span className="w-8 shrink-0" />
      )}
    </li>
  );
}
