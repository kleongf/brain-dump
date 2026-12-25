import { Menu } from "@base-ui/react/menu";
import { Orbit, Plus } from "lucide-react";
import type { ReactElement } from "react";
import { spaceTone } from "../colors";
import { menuItem, menuPopup } from "../components/buttons";
import { showError } from "../errors";
import { useStore } from "../store";
import { moveIdeas, moveToNewSpace } from "./move";

/** Asks where ideas should go. The trigger is the button that opens it. */
export default function MoveMenu({
  nodeIds,
  trigger,
}: {
  nodeIds: string[];
  trigger: ReactElement;
}) {
  const spaces = useStore((state) => state.spaces);
  const spaceId = useStore((state) => state.spaceId);
  return (
    <Menu.Root>
      <Menu.Trigger render={trigger} />
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} className="z-50">
          <Menu.Popup aria-label="Move to" className={menuPopup}>
            {spaceId !== null && (
              <Menu.Item
                className={menuItem}
                onClick={() => void moveIdeas(nodeIds, null).catch(showError)}
              >
                <span className="flex size-4 items-center justify-center text-ink-3">
                  <Orbit size={14} />
                </span>
                Overall
              </Menu.Item>
            )}
            {spaces.map(
              (space) =>
                space.id !== spaceId && (
                  <Menu.Item
                    key={space.id}
                    className={menuItem}
                    onClick={() => void moveIdeas(nodeIds, space.id).catch(showError)}
                  >
                    <span
                      style={spaceTone(spaces, space)}
                      className="tone-ink flex size-4 shrink-0 items-center justify-center"
                    >
                      <span className="size-2.5 rounded-full bg-current" />
                    </span>
                    <span className="truncate">{space.name}</span>
                  </Menu.Item>
                ),
            )}
            <Menu.Item
              className={menuItem}
              onClick={() => void moveToNewSpace(nodeIds).catch(showError)}
            >
              <span className="flex size-4 items-center justify-center text-ink-3">
                <Plus size={14} />
              </span>
              New space
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
