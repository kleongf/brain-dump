import type { GraphNode } from "@shared/types";
import { Hammer, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Approvals } from "../chat/ByItself";
import { JobButtons, outcome, Steps } from "../chat/Making";
import { textButton } from "../components/buttons";
import { showError } from "../errors";
import { useStore } from "../store";

/** Has the app make something for an idea, and shows how that is going. */
export function MadeFor({ node }: { node: GraphNode }) {
  // The newest comes first.
  const job = useStore(({ making }) => making.jobs.find(({ nodeId }) => nodeId === node.id));
  const [open, setOpen] = useState(false);
  const ongoing = job && ["waiting", "working", "asking"].includes(job.status);
  // What came out is an idea of its own, which is linked below.
  const news = job && job.status !== "done" && job.status !== "undone" ? job : null;
  return (
    <section aria-label="Made for this idea" className="border-t border-line pt-3">
      {news && (
        <div className="mb-1 flex flex-col gap-1.5">
          <p role="status" className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
            {news.status === "working" && (
              <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />
            )}
            {outcome(news)}
          </p>
          <Steps job={news} />
          <JobButtons job={news} />
        </div>
      )}
      {!ongoing &&
        (open ? (
          <Wish node={node} onDone={() => setOpen(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={`${textButton} -ml-2 flex items-center gap-1.5`}
          >
            <Hammer size={13} /> Make something for this
          </button>
        ))}
    </section>
  );
}

function Wish({ node, onDone }: { node: GraphNode; onDone: () => void }) {
  const [wish, setWish] = useState("");
  return (
    <form
      className="flex flex-col gap-2.5"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // The panel would close with it.
        event.preventDefault();
        onDone();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        window.brain.makeFor(node.id, wish).catch(showError);
        onDone();
      }}
    >
      <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
        What should it make?
        <input
          autoFocus
          value={wish}
          maxLength={1000}
          placeholder="Leave empty to let the app decide"
          onChange={(event) => setWish(event.target.value)}
          className="h-8 rounded-control bg-field px-2.5 text-[13px] font-normal text-ink placeholder:text-ink-3"
        />
      </label>
      <Approvals />
      <div className="flex gap-2">
        <button
          type="submit"
          className="h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover"
        >
          Start
        </button>
        <button type="button" onClick={onDone} className={`${textButton} h-8`}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** How something was made, on the idea that stands for it. */
export function MadeWith({ node }: { node: GraphNode }) {
  const job = useStore(({ making }) => making.jobs.find(({ madeId }) => madeId === node.id));
  if (!job) return null;
  return (
    <section className="flex flex-col gap-1.5 border-t border-line pt-3">
      <h3 className="text-[12px] font-medium text-ink-3">How it was made</h3>
      <Steps job={job} />
      <JobButtons job={job} />
    </section>
  );
}
