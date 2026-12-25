import { Download, List, Orbit } from "lucide-react";
import { Choices } from "../components/SettingControls";
import ListView from "../spaces/ListView";
import { setExportOpen, setView, useStore } from "../store";
import GraphView from "./GraphView";
import NodePanel from "./NodePanel";

/** The ideas of the open space, as a graph or as a list. */
export default function GraphPane() {
  const view = useStore((state) => state.view);
  const empty = useStore((state) => state.graph.nodes.length === 0);
  return (
    <section aria-label="Ideas" className="dark sky relative min-w-0 flex-1 text-ink">
      {view === "graph" ? <GraphView /> : <ListView />}
      <div className="drag absolute inset-x-0 top-0 flex h-13 items-center justify-end gap-2 px-3">
        <div className="no-drag">
          <Choices
            label="View"
            small
            value={view}
            onChange={setView}
            choices={[
              {
                value: "graph",
                label: "Graph",
                title: "explore it in 3D",
                icon: <Orbit size={13} />,
              },
              {
                value: "list",
                label: "List",
                title: "read it from top to bottom",
                icon: <List size={13} />,
              },
            ]}
          />
        </div>
        <button
          type="button"
          aria-label="Export"
          title="Export these ideas for another app or model"
          disabled={empty}
          onClick={() => setExportOpen(true)}
          className="flex size-7 items-center justify-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-50"
        >
          <Download size={15} />
        </button>
      </div>
      <NodePanel />
    </section>
  );
}
