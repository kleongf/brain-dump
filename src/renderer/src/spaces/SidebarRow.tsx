import type { SpaceId } from "@shared/types";
import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { kindTone } from "../colors";
import { useStore } from "../store";

/** How many todos in a space are due. */
export function Due({ spaceId }: { spaceId: SpaceId }) {
  const count = useStore((state) => state.due[spaceId ?? ""]);
  if (!count) return null;
  const words = `${count} ${count === 1 ? "todo is" : "todos are"} due`;
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      className="tone-tile ml-1.5 inline-block min-w-4.5 rounded-full px-1.5 text-center text-[11px] leading-4.5"
      style={kindTone("todo")}
    >
      {count}
    </span>
  );
}

export function Row({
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
