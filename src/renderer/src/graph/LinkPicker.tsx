import type { GraphNode } from "@shared/types";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { textButton } from "../components/buttons";
import KindMark from "../components/KindMark";
import { showError } from "../errors";
import { TextBox } from "./EditableText";

/** Links an idea to another one: first which, then why. */
export default function LinkPicker({ node, others }: { node: GraphNode; others: GraphNode[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<GraphNode | null>(null);
  const close = () => {
    setOpen(false);
    setQuery("");
    setChosen(null);
  };
  if (!others.length) return null;
  if (!open) {
    return (
      <button
        type="button"
        className={`${textButton} -ml-2 flex items-center gap-1.5`}
        onClick={() => setOpen(true)}
      >
        <Link2 size={13} /> Link to another idea
      </button>
    );
  }
  if (chosen) {
    return (
      <div className="px-2 text-[13px]">
        <p className="mb-1 font-medium">{chosen.title}</p>
        <TextBox
          label="Why they belong together"
          placeholder="Why? You can leave this empty."
          limit={200}
          onDone={(reason) => {
            close();
            if (reason !== null) {
              window.brain.addEdge(node.id, chosen.id, reason).catch(showError);
            }
          }}
        />
      </div>
    );
  }
  const words = query.toLowerCase().split(/\s+/);
  const matches = others
    .filter(({ title }) => words.every((word) => title.toLowerCase().includes(word)))
    .slice(0, 6);
  return (
    <div
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
    >
      <input
        autoFocus
        role="searchbox"
        aria-label="Idea to link to"
        placeholder="Which idea?"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches[0]) {
            event.preventDefault();
            setChosen(matches[0]);
          }
        }}
        className="h-8 w-full rounded-control bg-field px-2 text-[13px] outline-none placeholder:text-ink-3 focus:ring-1 focus:ring-accent"
      />
      <ul aria-label="Ideas to link to" className="mt-1">
        {matches.map((other) => (
          <li key={other.id}>
            <button
              type="button"
              onClick={() => setChosen(other)}
              className="flex w-full items-center gap-2 rounded-control px-2 py-1 text-left text-[13px] hover:bg-hover"
            >
              <KindMark kind={other.kind} address={other.address} />
              <span className="truncate">{other.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
