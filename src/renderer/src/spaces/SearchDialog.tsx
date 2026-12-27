import { Dialog } from "@base-ui/react/dialog";
import type { GraphNode, SearchResult } from "@shared/types";
import clsx from "clsx";
import {
  type KeyboardEvent,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import KindMark from "../components/KindMark";
import { Choices } from "../components/SettingControls";
import { showError } from "../errors";
import { goToNode, setSearchOpen, useSpace, useStore } from "../store";

/** Finds ideas in every space, by their words and by what they mean. */
export default function SearchDialog() {
  const open = useStore((state) => state.searchOpen);
  return (
    <Dialog.Root open={open} onOpenChange={setSearchOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup
          aria-label="Find ideas"
          className="fixed top-24 left-1/2 z-50 w-130 -translate-x-1/2 rounded-window bg-surface p-2 text-ink shadow-overlay outline-none"
        >
          <Search />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Where = "everywhere" | "here";

function Search() {
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<Where>("everywhere");
  const spaceId = useStore((state) => state.spaceId);
  const spaceName = useSpace()?.name ?? "Overall";
  const byWordsOnly = useStore((state) => state.status.meaning.state !== "ready");
  const wanted = useDeferredValue(query.trim());
  const [found, setFound] = useState<{ query: string; where: Where; results: SearchResult[] }>({
    query: "",
    where: "everywhere",
    results: [],
  });
  /** Enter was pressed before the search was done. */
  const hurry = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Whether the keyboard was in the list when the last results came. */
  const wasInList = useRef(false);

  const choose = (node: GraphNode) => {
    setSearchOpen(false);
    goToNode(node).catch(showError);
  };

  useEffect(() => {
    let current = true;
    const search = wanted
      ? window.brain.search(wanted.slice(0, 500), where === "here" ? { spaceId } : null)
      : Promise.resolve([]);
    search.then((results) => {
      if (!current) return;
      wasInList.current = !!list.current?.contains(document.activeElement);
      setFound({ query: wanted, where, results });
    }, showError);
    return () => {
      current = false;
    };
  }, [wanted, where, spaceId]);

  // The idea that was chosen may be gone. Without this, no key would do anything.
  useLayoutEffect(() => {
    if (wasInList.current && !list.current!.contains(document.activeElement)) {
      input.current!.focus();
    }
  }, [found]);

  const { results } = found;
  const isCurrent = found.query === query.trim() && found.where === where;

  // Not when the results come, because Enter can still be pressed before they are on screen.
  useEffect(() => {
    if (!hurry.current || !isCurrent) return;
    hurry.current = false;
    if (results[0]) choose(results[0].node);
  }, [results, isCurrent]);

  const buttons = () => [...(list.current?.querySelectorAll("button") ?? [])];
  /** Up from the first one leads back to the text. */
  const onListKeyDown = (event: KeyboardEvent) => {
    const all = buttons();
    const index = all.indexOf(event.target as HTMLButtonElement);
    if (event.key === "ArrowDown") all[Math.min(index + 1, all.length - 1)]?.focus();
    else if (event.key === "ArrowUp") (all[index - 1] ?? input.current)?.focus();
    else {
      // Whoever goes on typing means the text.
      const types = event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey;
      if (types || event.key === "Backspace") input.current?.focus();
      return;
    }
    event.preventDefault();
  };

  return (
    <>
      <div className="flex items-center gap-2 pr-1">
        <input
          ref={input}
          autoFocus
          role="searchbox"
          aria-label="Find ideas"
          placeholder={
            where === "here" ? `Find ideas in ${spaceName}` : "Find ideas in every space"
          }
          value={query}
          onChange={(event) => {
            hurry.current = false;
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              // The first one already looks chosen.
              const [first, second] = buttons();
              (second ?? first)?.focus();
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (isCurrent && results[0]) choose(results[0].node);
              else hurry.current = !isCurrent;
            }
          }}
          className="h-10 min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none placeholder:text-ink-3"
        />
        <Choices
          label="Where to look"
          small
          value={where}
          onChange={setWhere}
          choices={[
            { value: "everywhere", label: "Everywhere", title: "in every space" },
            { value: "here", label: "Here", title: `only in ${spaceName}` },
          ]}
        />
      </div>
      <ul
        ref={list}
        aria-label="Found ideas"
        aria-busy={!isCurrent}
        onKeyDown={onListKeyDown}
        className="group max-h-90 overflow-y-auto"
      >
        {results.map(({ node, spaceName: name }, index) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => choose(node)}
              className={clsx(
                "flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-[13.5px] outline-none hover:bg-hover focus:bg-accent-tint",
                // What Enter opens while the cursor is in the text.
                index === 0 && "not-group-focus-within:bg-accent-tint",
              )}
            >
              <KindMark kind={node.kind} address={node.address} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{node.title}</span>
                <Note node={node} query={found.query} />
              </span>
              <span className="max-w-32 truncate text-[12px] text-ink-2">{name ?? "Overall"}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.query && isCurrent && !results.length && (
        <p role="status" className="px-3 py-2 text-[13px] text-ink-2">
          Nothing found{where === "here" && ` in ${spaceName}`}.
        </p>
      )}
      {found.query && byWordsOnly && (
        <p className="px-3 py-1.5 text-[12px] text-ink-3">
          Only looks for the same words until the model for meaning has loaded.
        </p>
      )}
    </>
  );
}

/** The note that has the words in it, unless the title already does. */
function Note({ node, query }: { node: GraphNode; query: string }) {
  const words = query.toLowerCase().split(/\s+/);
  const has = (text: string) => words.some((word) => text.toLowerCase().includes(word));
  const note = has(node.title) ? undefined : node.notes.find(({ text }) => has(text));
  return note && <span className="block truncate text-[12px] text-ink-2">{note.text}</span>;
}
