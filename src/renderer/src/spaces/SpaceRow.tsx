import { Menu } from "@base-ui/react/menu";
import type { Space } from "@shared/types";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { spaceTone } from "../colors";
import { menuItem, menuPopup } from "../components/buttons";
import DeleteDialog, { type Question } from "../components/DeleteDialog";
import { showError } from "../errors";
import { deleteSpace, openSpace, setRenaming, useStore } from "../store";
import { Due, Row } from "./SidebarRow";

/** A space in the sidebar, with a menu to rename or delete it. */
export default function SpaceRow({ space }: { space: Space }) {
  const spaces = useStore((state) => state.spaces);
  const active = useStore(
    (state) => state.spaceId === space.id && !state.settingsOpen && !state.newsOpen,
  );
  const renaming = useStore((state) => state.renaming === space.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const tone = spaceTone(spaces, space);

  if (renaming) return <NameField space={space} />;
  return (
    <div
      className="group relative flex flex-col"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      onDoubleClick={() => setRenaming(space.id)}
    >
      <Row
        icon={<span className="size-2.5 rounded-full bg-current" />}
        tone={tone}
        active={active}
        onClick={() => void openSpace(space.id).catch(showError)}
      >
        {space.name}
        <Due spaceId={space.id} />
      </Row>
      <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Menu.Trigger
          aria-label={`Change ${space.name}`}
          onDoubleClick={(event) => event.stopPropagation()}
          className="absolute top-1 right-3 flex size-6 items-center justify-center rounded-[6px] bg-hover-2 text-ink-2 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 data-popup-open:opacity-100"
        >
          <Ellipsis size={14} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} className="z-50">
            <Menu.Popup
              className={menuPopup}
              // The name field and the dialog take the focus.
              finalFocus={(how) => how === "keyboard"}
            >
              <Menu.Item className={menuItem} onClick={() => setRenaming(space.id)}>
                <Pencil size={14} className="text-ink-3" />
                Rename
              </Menu.Item>
              <Menu.Item
                className={`${menuItem} text-red-ink`}
                onClick={() =>
                  setQuestion({
                    title: `Delete “${space.name}”?`,
                    text: "Its ideas and dumps are kept. They move to Overall.",
                    action: () => void deleteSpace(space.id).catch(showError),
                  })
                }
              >
                <Trash2 size={14} />
                Delete
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <DeleteDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}

function NameField({ space }: { space: Space }) {
  const spaces = useStore((state) => state.spaces);
  const stop = () => setRenaming(null);
  const save = (name: string) => {
    if (name.trim() && name !== space.name) {
      window.brain.renameSpace(space.id, name).catch(showError);
    }
  };
  return (
    <div className="mx-2 flex h-8 items-center gap-2 rounded-[8px] bg-surface px-2 shadow-[0_0_0_2px_var(--accent)]">
      <span
        style={spaceTone(spaces, space)}
        className="tone-ink flex size-4 shrink-0 items-center justify-center"
      >
        <span className="size-2.5 rounded-full bg-current" />
      </span>
      <input
        autoFocus
        aria-label="Name of the space"
        defaultValue={space.name}
        maxLength={100}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") event.currentTarget.value = space.name;
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.currentTarget.blur();
          // On to the first dump.
          document.querySelector<HTMLElement>("main textarea")?.focus();
        }}
        onBlur={(event) => {
          save(event.target.value);
          stop();
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium outline-none"
      />
    </div>
  );
}
