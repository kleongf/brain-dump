import type { EntryKind } from "@shared/types";
import clsx from "clsx";
import { ArrowUp, Paperclip } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Choices } from "../components/SettingControls";
import { showError } from "../errors";
import { useSettings } from "../settings";
import { useKeys } from "../shortcuts";
import { addFiles, getDraft, saveDraft, send, setMode, useStore } from "../store";
import { FilePicker, pastedFiles } from "./FileInput";
import MicButton from "./MicButton";
import { press, registerTextBox, useVoice } from "./voice";

const roundButton =
  "flex size-7 shrink-0 items-center justify-center rounded-[8px] transition-[background-color,color,scale] duration-200 enabled:active:scale-[0.94]";

const PLACEHOLDERS: Record<EntryKind, string> = {
  dump: "Dump whatever is on your mind…",
  question: "Ask about your ideas…",
};

/*
 * The look comes from Beautiful UI's PromptBar (https://beautifului.dev, MIT
 * License).
 */
export default function Composer() {
  const phase = useVoice((state) => state.phase);
  const { sendKeys } = useSettings();
  const askKeys = useKeys("ask");
  const spaceId = useStore((state) => state.spaceId);
  const mode = useStore((state) => state.mode);
  const text = useStore((state) => state.drafts[state.spaceId ?? ""] ?? "");
  const input = useRef<HTMLTextAreaElement>(null);

  /** Recordings put their text at the cursor. */
  useEffect(
    () =>
      registerTextBox({
        spaceId,
        insert: (words) => {
          const box = input.current;
          if (!box) return;
          const { value, selectionStart, selectionEnd } = box;
          const before = value.slice(0, selectionStart);
          const after = value.slice(selectionEnd);
          const start = before && !/\s$/.test(before) ? `${before} ${words}` : before + words;
          // First, so that whoever sees the words can already press Enter.
          box.focus();
          saveDraft(spaceId, after && !/^\s/.test(after) ? `${start} ${after}` : start + after);
          // Once the words have been drawn.
          requestAnimationFrame(() => box.setSelectionRange(start.length, start.length));
        },
      }),
    [spaceId],
  );

  const submit = () => {
    const words = getDraft(spaceId);
    // Looked up, because the last drawing may be older than what has happened since.
    if (!words.trim() || useVoice.getState().phase !== "idle") return;
    saveDraft(spaceId, "");
    send(words).catch((error: unknown) => {
      // Nothing that was typed may be lost.
      if (!getDraft(spaceId)) saveDraft(spaceId, words);
      showError(error);
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // While recording, Enter finishes it. The text can be checked before a
    // second Enter sends it.
    if (phase === "recording") {
      event.preventDefault();
      if (!event.repeat) press(event.timeStamp);
      return;
    }
    // This Enter only starts a new line.
    if (sendKeys === "command-enter" && !event.metaKey && !event.ctrlKey) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="px-4 pb-4">
      <div className="flex flex-col gap-1.5 rounded-[14px] border border-line bg-surface p-1.5 shadow-card transition-[border-color] duration-150 focus-within:border-accent">
        <textarea
          ref={input}
          autoFocus
          rows={2}
          value={text}
          onChange={(event) => saveDraft(spaceId, event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const files = pastedFiles(event.clipboardData);
            if (!files.length) return;
            event.preventDefault();
            void addFiles(files);
          }}
          aria-label={mode === "dump" ? "Brain dump" : "Question"}
          placeholder={
            phase === "recording"
              ? "Listening…"
              : phase === "transcribing"
                ? "Writing down what you said…"
                : PLACEHOLDERS[mode]
          }
          className="field-sizing-content max-h-60 min-h-14 w-full resize-none bg-transparent px-2 py-1.5 text-(length:--text) leading-[1.45] text-ink [overflow-wrap:anywhere] outline-none placeholder:text-ink-3"
        />
        <div className="flex items-center gap-1">
          <FilePicker
            onFiles={(files) => void addFiles(files)}
            aria-label="Add files"
            title="Add PDFs, Word documents, or text files. For a web page, paste its link into the text box."
            className={clsx(roundButton, "text-ink-2 hover:bg-hover hover:text-ink")}
          >
            <Paperclip size={15} />
          </FilePicker>
          <Choices
            label="What to do with the text"
            small
            value={mode}
            onChange={setMode}
            choices={[
              { value: "dump", label: "Dump", title: `turn it into ideas (${askKeys})` },
              { value: "question", label: "Ask", title: `find and connect ideas (${askKeys})` },
            ]}
          />
          <span className="flex-1" />
          <MicButton />
          <button
            type="button"
            aria-label="Send"
            disabled={!text.trim() || phase !== "idle"}
            onClick={submit}
            className={clsx(
              roundButton,
              "bg-accent-fill text-on-accent disabled:bg-line-strong disabled:text-ink-2",
            )}
          >
            <ArrowUp size={16} strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </div>
  );
}
