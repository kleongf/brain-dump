import { Dialog } from "@base-ui/react/dialog";
import type { ExportOptions, ExportPreview } from "@shared/types";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Choices, Toggle } from "../components/SettingControls";
import { showError } from "../errors";
import { setExportOpen, useStore } from "../store";

/** Writes ideas down for another app or model. */
export default function ExportDialog() {
  const open = useStore((state) => state.exportOpen);
  return (
    <Dialog.Root open={open} onOpenChange={setExportOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-150 max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-window bg-surface p-5 text-ink shadow-overlay outline-none">
          <Export />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** More than this takes the window seconds to show, and nobody reads it here. */
const SHOWN = 50_000;

const button = "h-8 rounded-control px-3 text-[13px] font-medium";

function Export() {
  const spaceId = useStore((state) => state.spaceId);
  const nodeIds = useStore((state) => state.exportIds);
  const [format, setFormat] = useState<ExportOptions["format"]>("markdown");
  const [originals, setOriginals] = useState(false);
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    window.brain.previewExport(spaceId, { format, originals, nodeIds }).then((written) => {
      if (!current) return;
      setPreview(written);
      setCopied(false);
    }, showError);
    return () => {
      current = false;
    };
  }, [spaceId, format, originals, nodeIds]);

  const copy = () => {
    if (preview) navigator.clipboard.writeText(preview.text).then(() => setCopied(true), showError);
  };
  const save = () => {
    window.brain
      .saveExport(spaceId, { format, originals, nodeIds })
      .then((saved) => saved && setExportOpen(false), showError);
  };

  const title =
    nodeIds === null
      ? "Export these ideas"
      : `Export ${nodeIds.length} ${nodeIds.length === 1 ? "idea" : "ideas"}`;
  return (
    <>
      <Dialog.Title className="text-[15px] font-semibold">{title}</Dialog.Title>
      <Dialog.Description className="mt-1 text-[13px] text-ink-2">
        {format === "markdown"
          ? "Best for pasting into another AI model, or for reading."
          : "Best for programs. It also has IDs and dates."}
      </Dialog.Description>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Choices
          label="Format"
          value={format}
          onChange={setFormat}
          choices={[
            { value: "markdown", label: "Markdown" },
            { value: "json", label: "JSON" },
          ]}
        />
        <div className="flex items-center gap-2 text-[13px]">
          <Toggle label="Include your original words" on={originals} onChange={setOriginals} />
          <span aria-hidden>Include your original words</span>
        </div>
      </div>
      <pre
        tabIndex={0}
        aria-label="Preview"
        className="mt-3 h-80 max-h-[45vh] overflow-auto rounded-control bg-inset p-3 font-mono text-[12px] wrap-anywhere whitespace-pre-wrap"
      >
        {preview?.text.slice(0, SHOWN)}
        {preview && preview.text.length > SHOWN && "…"}
      </pre>
      {preview && preview.text.length > SHOWN && (
        <p className="mt-1.5 text-[12px] text-ink-3">
          This is only the start. Copy and Save take all of it.
        </p>
      )}
      <div className="mt-4 flex items-center gap-2">
        <p
          className="flex-1 text-[12.5px] text-ink-2"
          title="How much another model has to read. Tokens are pieces of words."
        >
          {preview && `About ${roughly(preview.tokens).toLocaleString("en")} tokens`}
        </p>
        <Dialog.Close className={`${button} shadow-btn hover:bg-hover`}>Cancel</Dialog.Close>
        <button
          type="button"
          onClick={copy}
          className={`${button} flex items-center gap-1.5 shadow-btn hover:bg-hover`}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
        <button
          type="button"
          onClick={save}
          className={`${button} bg-accent-fill text-on-accent hover:opacity-90`}
        >
          Save…
        </button>
      </div>
    </>
  );
}

/** Two digits are as much as an estimate can promise. */
const roughly = (number: number) => Number(number.toPrecision(2));
