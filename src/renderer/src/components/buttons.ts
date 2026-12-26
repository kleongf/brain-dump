/** The looks of buttons that several parts of the window share. */
export const iconButton =
  "no-drag flex size-8 shrink-0 items-center justify-center rounded-[8px] text-ink-3 transition-colors duration-150 hover:bg-hover-2 hover:text-ink";

export const menuItem =
  "flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-2 text-[13px] outline-none data-highlighted:bg-hover-2";

export const textButton =
  "h-7 shrink-0 rounded-control px-2 text-[12.5px] font-medium text-accent-ink hover:bg-accent-tint";

export const menuPopup =
  "max-h-(--available-height) min-w-44 max-w-64 overflow-y-auto rounded-card bg-surface p-1 text-ink shadow-overlay outline-none";

/** Shows up when its row (a "group") is pointed at. */
export const smallButton =
  "flex size-6 shrink-0 items-center justify-center rounded-[6px] text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-hover-2 hover:text-ink focus-visible:opacity-100";
