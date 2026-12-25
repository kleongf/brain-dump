import { type ComponentProps, useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";

/** A button that opens the file dialog. */
export function FilePicker({
  onFiles,
  ...button
}: { onFiles: (files: File[]) => void } & ComponentProps<"button">) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button {...button} type="button" onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          // So that the same file can be chosen again.
          event.target.value = "";
        }}
      />
    </>
  );
}

/**
 * Takes files that are dropped anywhere in the window, and covers the part of
 * it that it is in while they are held over it.
 */
export function DropArea({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [over, setOver] = useState(false);
  const handle = useEffectEvent(onFiles);
  useEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    window.addEventListener(
      "dragover",
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      },
      { signal },
    );
    window.addEventListener(
      "dragleave",
      // It also leaves one part of the window for another.
      ({ relatedTarget }) => {
        if (!relatedTarget) setOver(false);
      },
      { signal },
    );
    window.addEventListener(
      "drop",
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        const files = withoutFolders(event.dataTransfer!);
        if (files.length) handle(files);
      },
      { signal },
    );
    return () => listening.abort();
  }, []);

  if (!over) return null;
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-[14px] border-2 border-dashed border-accent bg-surface/90 text-[13px] font-medium text-accent-ink">
      Drop files to add them
    </div>
  );
}

/** A folder looks like a file that cannot be read. */
function withoutFolders({ items }: DataTransfer): File[] {
  return [...items].flatMap((item) => {
    const file = item.getAsFile();
    if (!file) return [];
    if (!item.webkitGetAsEntry()?.isDirectory) return [file];
    toast.error(`“${file.name}” is a folder. Open it, and drop the files inside.`);
    return [];
  });
}

/** Files that were copied, or none if it is the text that is meant. */
export function pastedFiles({ files, types }: DataTransfer): File[] {
  // Word and Excel add a picture of the text that was copied.
  return types.includes("text/html") || types.includes("text/rtf") ? [] : [...files];
}
