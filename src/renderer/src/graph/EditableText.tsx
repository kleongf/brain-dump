import clsx from "clsx";
import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

const look = "w-full rounded-[6px] px-1.5 py-0.5 -mx-1.5 text-left [overflow-wrap:anywhere]";

/** A text that turns into a text box when it is clicked. */
export function EditableText({
  value,
  label,
  limit,
  onSave,
}: {
  value: string;
  /** What the text box is called. */
  label: string;
  limit: number;
  /** Not called if nothing changed. The text may be empty. */
  onSave: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        title="Click to change"
        onClick={() => setEditing(true)}
        className={clsx(look, "cursor-text whitespace-pre-wrap hover:bg-hover")}
      >
        {value}
      </button>
    );
  }
  return (
    <TextBox
      start={value}
      label={label}
      limit={limit}
      onDone={(text, byKey) => {
        flushSync(() => setEditing(false));
        if (byKey) button.current?.focus();
        if (text !== null && text !== value) onSave(text);
      }}
    />
  );
}

/** Enter or leaving it saves, and Escape does not. */
export function TextBox({
  start = "",
  label,
  limit,
  placeholder,
  onDone,
}: {
  start?: string;
  label: string;
  limit: number;
  placeholder?: string;
  /** Gets null for Escape. */
  onDone: (text: string | null, byKey: boolean) => void;
}) {
  const [text, setText] = useState(start);
  // Taking the box away makes it lose the focus, which would save once more.
  const done = useRef(false);
  const finish = (result: string | null, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(result, byKey);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter also accepts a suggestion while typing Japanese, for example.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      finish(text.trim(), true);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      finish(null, true);
    }
  };
  return (
    <textarea
      autoFocus
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      maxLength={limit}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onFocus={({ target }) => target.setSelectionRange(target.value.length, target.value.length)}
      onBlur={() => finish(text.trim(), false)}
      onKeyDown={onKeyDown}
      className={clsx(
        look,
        "block field-sizing-content resize-none bg-field outline-none focus:ring-1 focus:ring-accent placeholder:text-ink-3",
      )}
    />
  );
}
