import KindMark from "../components/KindMark";
import { openNode, useStore } from "../store";

/** The ideas from top to bottom, newest first. */
export default function ListView() {
  const nodes = useStore((state) => state.graph.nodes);
  return (
    <ul aria-label="List" className="h-full overflow-y-auto px-6 pt-15 pb-6">
      {nodes.toReversed().map((node) => (
        <li key={node.id}>
          <button
            type="button"
            onClick={() => openNode(node.id)}
            className="flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-[13.5px] hover:bg-hover"
          >
            <KindMark kind={node.kind} />
            {node.title}
          </button>
        </li>
      ))}
    </ul>
  );
}
