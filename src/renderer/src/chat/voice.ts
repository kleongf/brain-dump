import { MAX_RECORDING_SECONDS, SAMPLE_RATE, type SpaceId } from "@shared/types";
import { toast } from "sonner";
import { create } from "zustand";
import { showError } from "../errors";
import { getDraft, saveDraft, useStore } from "../store";
import { PressToTalk } from "./press";
import { Recorder } from "./recorder";

type Phase = "idle" | "opening" | "recording" | "transcribing";

interface VoiceState {
  phase: Phase;
  startedAt: number;
  level: number;
}

export const useVoice = create<VoiceState>(() => ({ phase: "idle", startedAt: 0, level: 0 }));

/** The text box on screen, which receives text at its cursor. */
interface TextBox {
  spaceId: SpaceId;
  insert: (text: string) => void;
}

const { getState: get, setState: set } = useVoice;
const MIN_SAMPLES = 0.3 * SAMPLE_RATE;

const button = new PressToTalk();
const recorder = new Recorder();
let textBox: TextBox | null = null;
/** The space where the recording began. */
let target: SpaceId = null;
let limit: ReturnType<typeof setTimeout> | undefined;
/** What to do once the microphone has finished opening. */
let whenOpen: "record" | "stop" | "discard" = "record";

export function registerTextBox(box: TextBox): () => void {
  textBox = box;
  return () => {
    if (textBox === box) textBox = null;
  };
}

/**
 * The times are when the keys and buttons moved, not when we got to hear of
 * it. Opening the microphone can hold things up, and would turn clicks into
 * holds.
 */
export function press(at: number): void {
  if (get().phase === "transcribing") return;
  if (useStore.getState().status.speech.state !== "ready") {
    toast("The speech model isn’t ready yet.");
    return;
  }
  act(button.press(at));
}

export function release(at: number): void {
  act(button.release(at));
}

export function interrupt(): void {
  act(button.interrupt());
}

/** Stop and throw the recording away. */
export function cancel(): void {
  const { phase } = get();
  button.reset();
  if (phase === "opening") whenOpen = "discard";
  if (phase !== "recording") return;
  clearTimeout(limit);
  recorder.stop();
  set({ phase: "idle", level: 0 });
}

function act(action: "start" | "stop" | null): void {
  if (action === "start") void start();
  if (action === "stop") void stop();
}

async function start(): Promise<void> {
  // The last press ended before the microphone opened, and it is still opening.
  if (get().phase !== "idle") {
    whenOpen = "record";
    return;
  }
  target = useStore.getState().spaceId;
  whenOpen = "record";
  set({ phase: "opening" });
  try {
    if (!(await window.brain.askForMicrophone())) throw new DOMException("", "NotAllowedError");
    await recorder.start((level) => {
      if (get().phase === "recording") set({ level });
    });
  } catch (error) {
    button.reset();
    set({ phase: "idle" });
    explain(error);
    return;
  }
  if (whenOpen !== "record") {
    recorder.stop();
    set({ phase: "idle" });
    if (whenOpen === "stop") {
      toast("The microphone is ready. Hold the button until you finish speaking.");
    }
    return;
  }
  set({ phase: "recording", startedAt: Date.now() });
  limit = setTimeout(() => {
    button.reset();
    toast(`Recording stopped after ${MAX_RECORDING_SECONDS / 60} minutes.`);
    void stop();
  }, MAX_RECORDING_SECONDS * 1000);
}

async function stop(): Promise<void> {
  if (get().phase === "opening") whenOpen = "stop";
  if (get().phase !== "recording") return;
  clearTimeout(limit);
  const samples = recorder.stop();
  if (samples.length < MIN_SAMPLES) {
    set({ phase: "idle", level: 0 });
    return;
  }
  set({ phase: "transcribing", level: 0 });
  try {
    const text = await window.brain.transcribe(samples);
    // Before the words appear, so that Enter can send them at once.
    set({ phase: "idle" });
    if (text) deliver(text);
    else toast("I didn’t hear any words. Try again?");
  } catch (error) {
    set({ phase: "idle" });
    showError(error);
  }
}

/** Put the text in the space where the recording began. */
function deliver(text: string): void {
  if (textBox?.spaceId === target) {
    textBox.insert(text);
    return;
  }
  const draft = getDraft(target).trimEnd();
  saveDraft(target, draft ? `${draft} ${text}` : text);
  toast("Your words are waiting in the space where you recorded them.");
}

function explain(error: unknown): void {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") {
    toast.error("The app is not allowed to use the microphone.", {
      action: {
        label: "Open settings",
        onClick: () => void window.brain.openMicrophoneSettings(),
      },
    });
  } else if (name === "NotFoundError") {
    toast.error("No microphone was found.");
  } else {
    toast.error("The microphone could not be started.");
  }
}
