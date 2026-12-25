import { useEffect, useRef } from "react";
import { useSpace, useStore } from "../store";
import Composer from "./Composer";
import EntryCard from "./EntryCard";

/** Everything that was put into the open space, and the text box for more. */
export default function ChatPane() {
  const space = useSpace();
  const entries = useStore((state) => state.entries);
  const end = useRef<HTMLDivElement>(null);
  const last = entries.at(-1);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [last?.id, last?.status, last?.answer.length]);

  return (
    <section aria-label="Dumps and questions" className="flex w-95 shrink-0 flex-col">
      <header className="drag flex h-13 shrink-0 items-center px-5">
        <h1 className="truncate text-[14px] font-semibold">{space?.name ?? "Overall"}</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {entries.length ? (
          <ol aria-label="History" className="flex flex-col gap-3">
            {entries.map((entry) => (
              <EntryCard key={entry.id} entry={entry} />
            ))}
          </ol>
        ) : (
          <Welcome />
        )}
        <div ref={end} />
      </div>
      <Composer />
    </section>
  );
}

function Welcome() {
  return (
    <div className="welcome flex h-full flex-col justify-center gap-2 px-3 text-center">
      <h2 className="text-[20px] font-semibold tracking-[-0.02em]">What’s on your mind?</h2>
      <p className="text-[13px] text-ink-2">
        Say it or type it in any order. It becomes ideas in the graph, linked to the ones you
        already have.
      </p>
    </div>
  );
}
