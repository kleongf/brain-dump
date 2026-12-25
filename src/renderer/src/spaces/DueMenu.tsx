import { Menu } from "@base-ui/react/menu";
import { addDays } from "@shared/days";
import type { GraphNode } from "@shared/types";
import clsx from "clsx";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { menuItem, menuPopup } from "../components/buttons";
import { showError } from "../errors";
import { sayDay } from "./groups";

/** When a todo is due, and a menu to change it. */
export default function DueMenu({ node, today }: { node: GraphNode; today: string }) {
  const [picking, setPicking] = useState(false);
  const { due, done } = node;
  const save = (day: string | null) => {
    if (day !== due) window.brain.updateNode(node.id, { due: day }).catch(showError);
  };

  if (picking) {
    return (
      <input
        type="date"
        autoFocus
        aria-label={`Date for ${node.title}`}
        defaultValue={due ?? today}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.value = due ?? "";
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.blur();
        }}
        // Not at every change, because a year that is half typed is one, too.
        onBlur={(event) => {
          save(event.target.value || null);
          setPicking(false);
        }}
        className="h-6 shrink-0 rounded-[6px] bg-field px-1.5 text-[12px] text-ink"
      />
    );
  }
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Due date of ${node.title}: ${due ? sayDay(due, today) : "none"}`}
        className={clsx(
          "flex h-6 shrink-0 items-center gap-1 rounded-[6px] px-1.5 text-[12px] hover:bg-hover-2",
          due && !done && due < today
            ? "font-medium text-red-ink"
            : due === today && !done
              ? "font-medium text-accent-ink"
              : "text-ink-3",
          !due &&
            "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100",
        )}
      >
        <CalendarDays size={13} />
        {due ? sayDay(due, today) : "Add date"}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} className="z-50">
          <Menu.Popup className={menuPopup}>
            {[
              { label: "Today", day: today },
              { label: "Tomorrow", day: addDays(today, 1) },
              { label: "In a week", day: addDays(today, 7) },
            ].map(({ label, day }) => (
              <Menu.Item key={label} className={menuItem} onClick={() => save(day)}>
                {label}
              </Menu.Item>
            ))}
            <Menu.Item className={menuItem} onClick={() => setPicking(true)}>
              Pick a date…
            </Menu.Item>
            {due && (
              <Menu.Item className={menuItem} onClick={() => save(null)}>
                No date
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
