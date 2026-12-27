import type { SpaceId } from "@shared/types";
import clsx from "clsx";
import { Orbit, PanelLeft, Plus, Search, Settings, Sunrise } from "lucide-react";
import { type ReactNode, useState } from "react";
import { iconButton } from "../components/buttons";
import { UpdateCard } from "../components/Updates";
import { showError } from "../errors";
import { useKeys } from "../shortcuts";
import {
  createSpace,
  hasNews,
  openSpace,
  setNewsOpen,
  setSearchOpen,
  setSettingsOpen,
  setSidebarOpen,
  useStore,
} from "../store";
import { droppedIdeas, hasIdeas, moveIdeas } from "./move";
import { Due, Row } from "./SidebarRow";
import SpaceRow from "./SpaceRow";

/*
 * Adapted from Beautiful UI's SidebarNav (https://beautifului.dev, MIT License).
 */
export default function Sidebar() {
  const open = useStore((state) => state.sidebarOpen);
  const spaces = useStore((state) => state.spaces);
  const spaceId = useStore((state) => state.spaceId);
  const settingsOpen = useStore((state) => state.settingsOpen);
  const isNews = useStore((state) => hasNews(state.news));
  const newsOpen = useStore((state) => state.newsOpen && !state.settingsOpen);
  const sidebarKeys = useKeys("sidebar");
  const searchKeys = useKeys("search");
  const newSpaceKeys = useKeys("newSpace");
  const settingsKeys = useKeys("settings");

  if (!open) {
    return (
      <div className="drag flex w-13 shrink-0 flex-col items-center bg-page pt-12">
        <button
          type="button"
          aria-label="Show sidebar"
          title={`Show sidebar (${sidebarKeys})`}
          className={iconButton}
          onClick={() => setSidebarOpen(true)}
        >
          <PanelLeft size={17} />
        </button>
      </div>
    );
  }

  return (
    <nav aria-label="Spaces" className="flex w-55 shrink-0 flex-col gap-px bg-page pb-2">
      <div className="drag flex h-13 shrink-0 items-center justify-end px-2">
        <button
          type="button"
          aria-label="Hide sidebar"
          title={`Hide sidebar (${sidebarKeys})`}
          className={iconButton}
          onClick={() => setSidebarOpen(false)}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <Row icon={<Search size={15} />} title={searchKeys} onClick={() => setSearchOpen(true)}>
        Find ideas
      </Row>
      {isNews && (
        <Row icon={<Sunrise size={15} />} active={newsOpen} onClick={() => setNewsOpen(!newsOpen)}>
          Since last time
        </Row>
      )}
      <DropTarget spaceId={null}>
        <Row
          icon={<Orbit size={15} />}
          active={spaceId === null && !settingsOpen && !newsOpen}
          onClick={() => void openSpace(null).catch(showError)}
        >
          Overall
          <Due spaceId={null} />
        </Row>
      </DropTarget>
      <div className="mt-3 flex items-center justify-between pr-3 pl-4">
        <h2 className="text-[12px] font-medium text-ink-3">Spaces</h2>
        <button
          type="button"
          aria-label="New space"
          title={`New space (${newSpaceKeys})`}
          onClick={() => void createSpace().catch(showError)}
          className="flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover-2 hover:text-ink"
        >
          <Plus size={14} />
        </button>
      </div>
      {/* The room around it is for the focus ring, which would be cut off. */}
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto py-1">
        {spaces.map((space) => (
          <DropTarget key={space.id} spaceId={space.id}>
            <SpaceRow space={space} />
          </DropTarget>
        ))}
      </div>
      <UpdateCard />
      <Row
        icon={<Settings size={15} />}
        title={settingsKeys}
        active={settingsOpen}
        onClick={() => setSettingsOpen(!settingsOpen)}
      >
        Settings
      </Row>
    </nav>
  );
}

/** Ideas can be dragged here from the list, to move them into the space. */
function DropTarget({ spaceId, children }: { spaceId: SpaceId; children: ReactNode }) {
  const open = useStore((state) => state.spaceId === spaceId);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(event) => {
        if (open || !hasIdeas(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (open || !hasIdeas(event)) return;
        event.preventDefault();
        void moveIdeas(droppedIdeas(event), spaceId).catch(showError);
      }}
      className={clsx(
        "flex shrink-0 flex-col",
        over && "[&_button]:bg-accent-tint [&_button]:text-accent-ink",
      )}
    >
      {children}
    </div>
  );
}
