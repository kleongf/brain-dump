import type { GraphNode, Look } from "@shared/types";
import { Globe, LoaderCircle, X } from "lucide-react";
import { WebLink } from "../chat/Looking";
import { smallButton, textButton } from "../components/buttons";
import { showError } from "../errors";
import { useStore } from "../store";

/** What the app found on the web for an idea, apart from the person's own notes. */
export default function Findings({ node }: { node: GraphNode }) {
  const { looks, problem } = useStore((state) => state.looking);
  // The newest comes first.
  const look = looks.find(({ nodeId }) => nodeId === node.id);
  const { findings } = node;
  const news = stateOf(look, problem);
  return (
    <section className="border-t border-line pt-3">
      {findings.length > 0 && (
        <>
          <h3 className="mb-1 text-[12px] font-medium text-ink-3">Found on the web</h3>
          <ul aria-label="Found on the web" className="mb-2 flex flex-col gap-2">
            {findings.map(({ id, text, sentence, title, address }) => (
              <li key={id} className="group flex items-start gap-1">
                <div className="min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]">
                  <p title={`The page says: “${sentence}”`}>{text}</p>
                  <WebLink address={address} name={title} />
                </div>
                <button
                  type="button"
                  aria-label="Remove what was found"
                  title="Remove"
                  onClick={() => void window.brain.deleteFinding(id).catch(showError)}
                  className={smallButton}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-2">
        {look && (look.status === "working" || look.status === "waiting") ? (
          <button
            type="button"
            onClick={() => void window.brain.stopLook(look.id).catch(showError)}
            className={`${textButton} -ml-2`}
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void window.brain.lookInto(node.id).catch(showError)}
            className={`${textButton} -ml-2 flex items-center gap-1.5`}
          >
            <Globe size={13} /> {look ? "Look again" : "Look into this"}
          </button>
        )}
        <span role="status" className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
          {look?.status === "working" && (
            <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />
          )}
          {news}
        </span>
      </div>
    </section>
  );
}

function stateOf(look: Look | undefined, problem: string | null): string | null {
  switch (look?.status) {
    case "working":
      return "Looking on the web…";
    case "waiting":
      return problem ? `Later. ${problem}` : "Waiting for its turn";
    case "error":
      return look.error;
    case "done":
      return look.found ? null : "Nothing useful found";
    default:
      return null;
  }
}
