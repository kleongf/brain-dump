import { SEARCH_SERVICES } from "@shared/settings";
import { LoaderCircle } from "lucide-react";
import { useSettings } from "../settings";
import { addFiles, useSpace, useStore } from "../store";
import Composer from "./Composer";
import { DropArea } from "./FileInput";
import History from "./History";
import ByItself from "./ByItself";
import { LookLine } from "./Looking";
import { MakeLine } from "./Making";

/** Everything that was put into the open space, and the text box for more. */
export default function ChatPane() {
  const space = useSpace();
  const empty = useStore((state) => !state.entries.length);

  return (
    <section aria-label="Dumps and questions" className="relative flex w-95 shrink-0 flex-col">
      <header className="drag flex h-13 shrink-0 items-center gap-3 px-5">
        <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold">
          {space?.name ?? "Overall"}
        </h1>
        <ByItself />
      </header>
      <History>{empty && <Welcome />}</History>
      <Reading />
      <LookLine />
      <MakeLine />
      <Composer />
      <DropArea onFiles={(files) => void addFiles(files)} />
    </section>
  );
}

/** Long PDFs take a while before they show up in the history. */
function Reading() {
  const reading = useStore((state) => state.reading);
  const spaceId = useStore((state) => state.spaceId);
  const [first, ...others] = reading.filter((file) => file.spaceId === spaceId);
  return (
    <div role="status" className="px-5 text-[12.5px] text-ink-2">
      {first && (
        <p className="flex items-center gap-2 pb-2">
          <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />
          <span className="truncate">Reading {first.name}</span>
          {others.length > 0 && <span className="shrink-0">and {others.length} more</span>}
        </p>
      )}
    </div>
  );
}

function Welcome() {
  const looks = useStore((state) => state.looking.alone);
  const makes = useStore((state) => state.making.alone);
  const service = useSettings((settings) => SEARCH_SERVICES[settings.searchService].name);
  return (
    <div className="welcome flex h-full flex-col justify-center gap-2 px-3 text-center">
      <h2 className="text-[20px] font-semibold tracking-[-0.02em]">What’s on your mind?</h2>
      <p className="text-[13px] text-ink-2">
        Say it or type it in any order. It becomes ideas in the graph, linked to the ones you
        already have. You can also drop in files, or paste the link to a web page.
      </p>
      {(looks || makes) && (
        <p className="text-[12.5px] text-ink-3">
          {looks &&
            `New ideas are looked up on the web, unless they seem personal. Only a few search words go to ${service}. `}
          {makes &&
            "The app finishes small ideas and makes a start on large ones. It asks before it changes your own files. "}
          You can turn {looks && makes ? "both" : "it"} off above.
        </p>
      )}
    </div>
  );
}
