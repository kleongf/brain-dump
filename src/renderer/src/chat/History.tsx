import { ArrowDown } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { textButton } from "../components/buttons";
import { useStore } from "../store";
import EntryCard from "./EntryCard";
import { byDay, nameOfDay } from "./byDay";

/** How many entries are drawn at first, and added each time at the top. */
const STEP = 30;
/** This close to an end, in pixels, counts as being there. */
const NEAR = 48;

/** What was put into the open space. It follows along unless scrolled up. */
export default function History({ children }: { children?: ReactNode }) {
  const entries = useStore((state) => state.entries);
  /** How many of the oldest are left out. */
  const [hidden, setHidden] = useState(() => Math.max(0, entries.length - STEP));
  const [atEnd, setAtEnd] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const days = useMemo(() => byDay(entries.slice(hidden)), [entries, hidden]);
  const more = hidden > 0;
  const last = entries.at(-1);

  const goToEnd = () => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  };
  // Something new is always worth seeing.
  useEffect(goToEnd, [last?.id]);
  useEffect(() => {
    if (atEnd) goToEnd();
    // Only when the last entry grows, and not when the person scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.status, last?.answer.length]);

  const showEarlier = () => {
    // The browser keeps what is on screen in place, but not at the very top.
    if (box.current?.scrollTop === 0) box.current.scrollTop = 1;
    setHidden((count) => Math.max(0, count - STEP));
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={box}
        onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
          setAtEnd(scrollHeight - scrollTop - clientHeight < NEAR);
          if (more && scrollTop < NEAR) showEarlier();
        }}
        className="h-full overflow-y-auto px-4 pb-4"
      >
        {more && (
          <div className="flex justify-center pb-2 [overflow-anchor:none]">
            <button type="button" className={textButton} onClick={showEarlier}>
              Show earlier
            </button>
          </div>
        )}
        {entries.length > 0 && (
          <ol aria-label="History" className="flex flex-col gap-3">
            {days.flatMap(({ day, entries }) => [
              <li
                key={day}
                // It moves up when earlier entries of its day appear.
                className="[overflow-anchor:none] pt-1 text-center text-[12px] font-medium text-ink-3"
              >
                {nameOfDay(day)}
              </li>,
              ...entries.map((entry) => <EntryCard key={entry.id} entry={entry} />),
            ])}
          </ol>
        )}
        {children}
      </div>
      {!atEnd && (
        <button
          type="button"
          onClick={goToEnd}
          className="absolute bottom-3 left-1/2 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12.5px] font-medium text-ink-2 shadow-card hover:text-ink"
        >
          <ArrowDown size={14} />
          Newest
        </button>
      )}
    </div>
  );
}
