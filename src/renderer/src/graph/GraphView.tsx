import clsx from "clsx";
import { Maximize, X } from "lucide-react";
import type { NodeKind } from "@shared/types";
import { memo, useEffect, useRef, useState } from "react";
import { kindTone } from "../colors";
import { iconButton } from "../components/buttons";
import { showError } from "../errors";
import { useSettings } from "../settings";
import { lightUp, openNode, savePlaces, useStore } from "../store";
import { GraphScene } from "./GraphScene";

/** The idea panel and the space around it, in pixels. */
const PANEL = 332;

/** The ideas of the open space in 3D, with a strip on the left that has a mark for each. */
export default function GraphView() {
  const graph = useStore((state) => state.graph);
  const nodeId = useStore((state) => state.nodeId);
  const lit = useStore((state) => state.lit);
  const solids = useSettings((settings) => settings.solids);
  const host = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLUListElement>(null);
  const [scene, setScene] = useState<GraphScene | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let made: GraphScene | null = null;
    // Not at once, so that nothing is made for a view that is gone again.
    const timer = requestAnimationFrame(() => {
      try {
        made = new GraphScene(host.current!, {
          onPick: (id) => {
            openNode(id);
            if (!id) lightUp([]);
          },
          // By hand, because React would go through thousands of marks each time.
          onHover: (id) => {
            strip.current?.querySelector("[data-hovered]")?.removeAttribute("data-hovered");
            strip.current?.querySelector(`[data-idea="${id}"]`)?.setAttribute("data-hovered", "");
          },
          onRest: (places) => void savePlaces(places).catch(showError),
        });
        setScene(made);
      } catch {
        setBroken(true);
      }
    });
    return () => {
      cancelAnimationFrame(timer);
      made?.dispose();
      setScene(null);
    };
  }, []);
  useEffect(() => scene?.setSolids(solids), [scene, solids]);
  useEffect(() => scene?.setGraph(graph), [scene, graph]);
  useEffect(
    () => scene?.setFocus({ nodeId, lit, covered: nodeId ? PANEL : 0 }),
    [scene, nodeId, lit],
  );
  useEffect(() => {
    strip.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, [nodeId]);

  const found = new Set(lit);
  const empty = graph.nodes.length === 0;
  return (
    <div className="relative h-full overflow-hidden">
      <div ref={host} data-testid="graph" className="absolute inset-0" />
      {(empty || broken) && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-16 text-center text-[13px] text-ink-2">
          {broken
            ? "The 3D view can’t start on this Mac. The marks on the left and the list still work."
            : "Your ideas will appear here."}
        </p>
      )}
      <ul
        ref={strip}
        aria-label="Graph"
        data-links={graph.edges.length}
        onPointerLeave={() => scene?.hover(null)}
        className="no-bar absolute top-13 bottom-12 left-0 flex w-10 flex-col overflow-y-auto py-2"
      >
        {graph.nodes.map(({ id, title, kind }) => (
          <Mark
            key={id}
            id={id}
            title={title}
            kind={kind}
            open={id === nodeId}
            lit={found.has(id)}
            someLit={found.size > 0}
            scene={scene}
          />
        ))}
      </ul>
      {!empty && !broken && (
        <button
          type="button"
          aria-label="Show everything"
          title="Show everything"
          onClick={() => scene?.showAll()}
          className={clsx(iconButton, "absolute bottom-2 left-2")}
        >
          <Maximize size={15} />
        </button>
      )}
      {lit.length > 0 && (
        <div className="absolute bottom-3 left-14 flex items-center gap-1 rounded-full bg-surface py-1 pr-1 pl-3 text-[12.5px] shadow-overlay">
          <span role="status">
            {lit.length === 1 ? "1 idea found" : `${lit.length} ideas found`}
          </span>
          <button
            type="button"
            aria-label="Stop highlighting"
            title="Stop highlighting"
            onClick={() => lightUp([])}
            className="flex size-6 items-center justify-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

/** An idea in the strip. It only gets what it shows, so that one change does not draw them all again. */
const Mark = memo(function Mark({
  id,
  title,
  kind,
  open,
  lit,
  someLit,
  scene,
}: {
  id: string;
  title: string;
  kind: NodeKind;
  open: boolean;
  lit: boolean;
  someLit: boolean;
  scene: GraphScene | null;
}) {
  return (
    <li className="shrink-0 first:mt-auto last:mb-auto">
      <button
        type="button"
        data-idea={id}
        aria-pressed={open}
        data-lit={lit}
        onClick={() => openNode(id)}
        onPointerEnter={() => scene?.hover(id)}
        onFocus={(event) => event.target.matches(":focus-visible") && scene?.hover(id)}
        onBlur={() => scene?.hover(null)}
        style={kindTone(kind)}
        className={clsx("graph-mark", someLit && "some-lit")}
      >
        <span className="sr-only">{title}</span>
      </button>
    </li>
  );
});
