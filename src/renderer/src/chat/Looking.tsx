import { Dialog } from "@base-ui/react/dialog";
import { SEARCH_SERVICES } from "@shared/settings";
import type { Look } from "@shared/types";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { textButton } from "../components/buttons";
import { Toggle } from "../components/SettingControls";
import { showError } from "../errors";
import { useSettings } from "../settings";
import { openNode, setLooksOpen, useStore } from "../store";

/** Whether the app looks into the new ideas of this space by itself. */
export function LookSwitch() {
  const spaceId = useStore((state) => state.spaceId);
  const alone = useStore((state) => state.looking.alone);
  const service = useSettings((settings) => SEARCH_SERVICES[settings.searchService].name);
  const change = (on: boolean) => {
    window.brain.setLookAlone(spaceId, on).then(() => {
      if (on) toast(`New ideas here are looked up on the web. The search words go to ${service}.`);
    }, showError);
  };
  return (
    <div className="no-drag flex shrink-0 items-center gap-2 text-[12.5px] text-ink-2">
      <span aria-hidden>Look things up</span>
      <Toggle label="Look things up" on={alone} onChange={change} />
    </div>
  );
}

const openedAt = Date.now();
const count = (number: number, one: string) => `${number} ${one}${number === 1 ? "" : "s"}`;

/** One line about what is going on, or what is new. It leads to the whole list. */
export function LookLine() {
  const { looks, problem } = useStore((state) => state.looking);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const now = looks.find(({ status }) => status === "working");
  const waiting = looks.filter(({ status }) => status === "waiting").length;
  const news = looks.filter(
    ({ id, found, createdAt }) => found > 0 && createdAt >= openedAt && !seen.has(id),
  );
  // An idea can be looked into more than once.
  const ideas = new Set(news.map(({ id, nodeId }) => nodeId ?? id)).size;
  const line = now ? (
    <>
      <LoaderCircle size={13} className="shrink-0 animate-spin text-accent-ink" />
      <span className="truncate">Looking into “{now.title}”</span>
      {waiting > 0 && <span className="shrink-0">and {waiting} more</span>}
    </>
  ) : waiting && problem ? (
    <span className="min-w-0 flex-1">
      {count(waiting, "idea")} will be looked into later. {problem}
    </span>
  ) : ideas ? (
    <span className="truncate">Found something for {count(ideas, "idea")}</span>
  ) : (
    looks.length > 0 && <span className="truncate text-ink-3">Looked up on the web</span>
  );
  return (
    <>
      <div className="px-5 text-[12.5px] text-ink-2">
        {line && (
          <div className="flex items-center gap-2 pb-2">
            <div role="status" className="flex min-w-0 flex-1 items-center gap-2">
              {line}
            </div>
            <button
              type="button"
              aria-label="Show what was looked up"
              onClick={() => {
                setSeen(new Set(looks.map(({ id }) => id)));
                setLooksOpen(true);
              }}
              className={`${textButton} -my-1`}
            >
              Show
            </button>
          </div>
        )}
      </div>
      <LooksDialog />
    </>
  );
}

function LooksDialog() {
  const open = useStore((state) => state.looksOpen);
  const looks = useStore((state) => state.looking.looks);
  return (
    <Dialog.Root open={open} onOpenChange={setLooksOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-4rem)] w-140 max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-window bg-surface text-ink shadow-overlay outline-none">
          <header className="flex items-start gap-3 p-5 pb-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[15px] font-semibold">Looked up</Dialog.Title>
              <Dialog.Description className="text-[12.5px] text-ink-3">
                Everything the app searched for and read in this space, the newest first.
              </Dialog.Description>
            </div>
            <Dialog.Close className="h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover">
              Done
            </Dialog.Close>
          </header>
          <ul
            aria-label="Looked up"
            // It scrolls, so the keyboard has to get to it.
            tabIndex={0}
            className="min-h-0 divide-y divide-line overflow-y-auto border-t border-line px-5"
          >
            {looks.map((look) => (
              <LookRow key={look.id} look={look} />
            ))}
            {!looks.length && <li className="py-4 text-[13px] text-ink-2">Nothing yet.</li>}
          </ul>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function outcome({ status, found, searches, error }: Look): string {
  switch (status) {
    case "waiting":
      return "Waiting";
    case "working":
      return "Looking now";
    case "stopped":
      return "Stopped";
    case "undone":
      return "Undone";
    case "error":
      return error ?? "This did not work.";
    case "done":
      if (!searches.length) return "Nothing to look up";
      return found ? `Found ${count(found, "thing")}` : "Found nothing useful";
  }
}

function LookRow({ look }: { look: Look }) {
  const { id, nodeId, title, status, searches, pages, found } = look;
  const ongoing = status === "waiting" || status === "working";
  return (
    <li className="py-3 text-[13px]">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {nodeId ? (
            <button
              type="button"
              onClick={() => {
                setLooksOpen(false);
                openNode(nodeId);
              }}
              className="max-w-full truncate text-left font-medium hover:underline"
            >
              {title}
            </button>
          ) : (
            <p className="truncate font-medium">{title}</p>
          )}
          <p className="text-[12.5px] text-ink-2">{outcome(look)}</p>
        </div>
        {ongoing && (
          <button
            type="button"
            onClick={() => void window.brain.stopLook(id).catch(showError)}
            className={textButton}
          >
            Stop
          </button>
        )}
        {status === "done" && found > 0 && (
          <button
            type="button"
            onClick={() => void window.brain.undoLook(id).catch(showError)}
            className={textButton}
          >
            Undo
          </button>
        )}
      </div>
      {searches.length > 0 && (
        <p className="mt-1.5 text-[12.5px] text-ink-3">
          Searched for {searches.map((words) => `“${words}”`).join(", ")}
        </p>
      )}
      {pages.length > 0 && (
        <ul aria-label="Pages read" className="mt-1 flex flex-col gap-0.5">
          {pages.map(({ title: name, address }) => (
            <li key={address}>
              <WebLink address={address} name={name} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function WebLink({ address, name }: { address: string; name?: string }) {
  const { hostname } = new URL(address);
  return (
    <a
      href={address}
      target="_blank"
      rel="noreferrer"
      title={address}
      className="inline-flex max-w-full items-center gap-1 text-[12.5px] text-accent-ink hover:underline"
    >
      <span className="truncate">{name ? `${name} (${hostname})` : hostname}</span>
      <ExternalLink size={12} className="shrink-0" />
    </a>
  );
}
