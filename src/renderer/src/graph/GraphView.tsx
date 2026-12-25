import { openNode, useStore } from "../store";

/**
 * A stand-in until the 3D view is here.
 *
 * The buttons have to stay when it is: they are how the keyboard, screen
 * readers, and the tests get to an idea.
 */
export default function GraphView() {
  const { nodes, edges } = useStore((state) => state.graph);
  const nodeId = useStore((state) => state.nodeId);
  const lit = useStore((state) => state.lit);
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-16">
      <ul
        aria-label="Graph"
        data-links={edges.length}
        className="flex flex-wrap justify-center gap-2"
      >
        {nodes.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              aria-pressed={node.id === nodeId}
              data-lit={lit.includes(node.id)}
              onClick={() => openNode(node.id)}
              className="rounded-full bg-field px-3 py-1 text-[13px] data-[lit=true]:bg-accent-fill data-[lit=true]:text-on-accent"
            >
              {node.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
