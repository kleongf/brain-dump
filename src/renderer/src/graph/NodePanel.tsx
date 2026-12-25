import { X } from "lucide-react";
import KindMark from "../components/KindMark";
import { openNode, useStore } from "../store";

/** Everything about the open idea. */
export default function NodePanel() {
  const { nodes, edges } = useStore((state) => state.graph);
  const nodeId = useStore((state) => state.nodeId);
  const node = nodes.find(({ id }) => id === nodeId);
  if (!node) return null;
  const links = edges.flatMap((edge) => {
    if (edge.a !== node.id && edge.b !== node.id) return [];
    const other = nodes.find(({ id }) => id === (edge.a === node.id ? edge.b : edge.a));
    return other ? [{ edge, other }] : [];
  });
  return (
    <aside
      aria-label={node.title}
      className="absolute top-13 right-3 bottom-3 w-80 overflow-y-auto rounded-window bg-surface p-4 shadow-overlay"
    >
      <div className="flex items-start gap-2">
        <span className="mt-1">
          <KindMark kind={node.kind} />
        </span>
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold">{node.title}</h2>
        <button
          type="button"
          aria-label="Close"
          onClick={() => openNode(null)}
          className="flex size-7 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"
        >
          <X size={15} />
        </button>
      </div>
      <ul aria-label="Notes" className="mt-3 list-disc pl-5 text-(length:--text)">
        {node.notes.map((note) => (
          <li key={note.id}>{note.text}</li>
        ))}
      </ul>
      {links.length > 0 && (
        <ul
          aria-label="Linked ideas"
          className="mt-4 flex flex-col gap-1 border-t border-line pt-3"
        >
          {links.map(({ edge, other }) => (
            <li key={edge.id}>
              <button
                type="button"
                onClick={() => openNode(other.id)}
                className="w-full rounded-control px-2 py-1 text-left text-[13px] hover:bg-hover"
              >
                <span className="font-medium">{other.title}</span>
                <span className="block text-[12px] text-ink-3">{edge.reason}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
