import clsx from "clsx";
import { Orbit, PanelLeft, Plus, Search, Settings } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { spaceTone } from "../colors";
import { iconButton } from "../components/buttons";
import { showError } from "../errors";
import { useKeys } from "../shortcuts";
import {
  createSpace,
  openSpace,
  setSearchOpen,
  setSettingsOpen,
  setSidebarOpen,
  useStore,
} from "../store";

/*
 * Adapted from Beautiful UI's SidebarNav (https://beautifului.dev, MIT License).
 */
export default function Sidebar() {
  const open = useStore((state) => state.sidebarOpen);
  const spaces = useStore((state) => state.spaces);
  const spaceId = useStore((state) => state.spaceId);
  const settingsOpen = useStore((state) => state.settingsOpen);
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
      <Row
        icon={<Orbit size={15} />}
        active={spaceId === null && !settingsOpen}
        onClick={() => void openSpace(null).catch(showError)}
      >
        Overall
      </Row>
      <div className="mt-3 flex items-center justify-between pr-3 pb-0.5 pl-4">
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
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto">
        {spaces.map((space) => (
          <Row
            key={space.id}
            icon={<span className="size-2.5 rounded-full bg-current" />}
            tone={spaceTone(spaces, space)}
            active={spaceId === space.id && !settingsOpen}
            onClick={() => void openSpace(space.id).catch(showError)}
          >
            {space.name}
          </Row>
        ))}
      </div>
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

function Row({
  icon,
  tone,
  title,
  active = false,
  onClick,
  children,
}: {
  icon: ReactNode;
  tone?: CSSProperties;
  title?: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={clsx(
        "mx-2 flex min-h-8 items-center gap-2 rounded-[8px] px-2 text-left text-[13.5px] font-medium",
        active ? "bg-accent-tint text-accent-ink" : "text-ink-2 hover:bg-hover-2",
      )}
    >
      <span
        style={tone}
        className={clsx(
          "flex size-4 items-center justify-center",
          tone ? "tone-ink" : "text-ink-3",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}
