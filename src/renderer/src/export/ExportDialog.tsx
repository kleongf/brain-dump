import { Dialog } from "@base-ui/react/dialog";
import type { ExportPreview } from "@shared/types";
import { useEffect, useState } from "react";
import { showError } from "../errors";
import { setExportOpen, useStore } from "../store";

const OPTIONS = { format: "markdown", originals: false, nodeIds: null } as const;

/** Writes the open graph down for another app or model. */
export default function ExportDialog() {
  const open = useStore((state) => state.exportOpen);
  return (
    <Dialog.Root open={open} onOpenChange={setExportOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-130 -translate-x-1/2 -translate-y-1/2 rounded-window bg-surface p-5 text-ink shadow-overlay outline-none">
          <Dialog.Title className="text-[15px] font-semibold">Export these ideas</Dialog.Title>
          <Preview />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Preview() {
  const spaceId = useStore((state) => state.spaceId);
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  useEffect(() => {
    window.brain.previewExport(spaceId, OPTIONS).then(setPreview, showError);
  }, [spaceId]);
  return (
    <>
      <pre
        tabIndex={0}
        aria-label="Preview"
        className="mt-3 max-h-80 overflow-auto rounded-control bg-inset p-3 font-mono text-[12px] whitespace-pre-wrap"
      >
        {preview?.text}
      </pre>
      <div className="mt-4 flex justify-end gap-2">
        <Dialog.Close className="h-8 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover">
          Cancel
        </Dialog.Close>
        <button
          type="button"
          onClick={() => {
            window.brain
              .saveExport(spaceId, OPTIONS)
              .then((saved) => saved && setExportOpen(false), showError);
          }}
          className="h-8 rounded-control bg-accent-fill px-3 text-[13px] font-medium text-on-accent"
        >
          Save
        </button>
      </div>
    </>
  );
}
