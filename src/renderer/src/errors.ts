import { toast } from "sonner";

/** Electron puts its own words in front of an error from the main process. */
export function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
}

export function showError(error: unknown): void {
  toast.error(messageOf(error));
}
