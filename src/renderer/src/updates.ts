import { useVoice } from "./chat/voice";
import { useStore } from "./store";

const TYPING_MS = 5_000;

/**
 * Tells the main process when a restart would lose something it cannot see: a
 * recording, a file that is being read, or words that were not sent or saved.
 */
export function holdUpdates(): void {
  let typing: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  const tell = () => {
    const { drafts, reading } = useStore.getState();
    const unsent = reading.length > 0 || Object.values(drafts).some((text) => text.trim());
    const hold = typing !== undefined || unsent || useVoice.getState().phase !== "idle";
    if (hold === held) return;
    held = hold;
    void window.brain.holdUpdate(hold);
  };
  useVoice.subscribe(tell);
  useStore.subscribe(tell);
  document.addEventListener(
    "input",
    () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        typing = undefined;
        tell();
      }, TYPING_MS);
      tell();
    },
    true,
  );
}
