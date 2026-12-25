import { Dialog } from "@base-ui/react/dialog";
import type { SearchResult } from "@shared/types";
import { useDeferredValue, useEffect, useState } from "react";
import KindMark from "../components/KindMark";
import { showError } from "../errors";
import { goToNode, setSearchOpen, useStore } from "../store";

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

function Search() {
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query.trim());
  const [results, setResults] = useState<SearchResult[]>([]);
  useEffect(() => {
    let current = true;
    const search = wanted ? window.brain.search(wanted.slice(0, 500), null) : Promise.resolve([]);
    search.then((found) => current && setResults(found), showError);
    return () => {
      current = false;
    };
  }, [wanted]);
  return (
    <>
      <input
        autoFocus
        role="searchbox"
        aria-label="Find ideas"
        placeholder="Find ideas in every space"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-10 w-full bg-transparent px-3 text-[15px] placeholder:text-ink-3"
      />
      <ul aria-label="Found ideas" className="max-h-90 overflow-y-auto">
        {results.map(({ node, spaceName }) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                goToNode(node).catch(showError);
              }}
              className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-[13.5px] hover:bg-hover"
            >
              <KindMark kind={node.kind} />
              <span className="min-w-0 flex-1 truncate">{node.title}</span>
              <span className="text-[12px] text-ink-3">{spaceName ?? "Overall"}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
