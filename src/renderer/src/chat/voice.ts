import { MAX_RECORDING_SECONDS, SAMPLE_RATE, type SpaceId } from "@shared/types";
import { toast } from "sonner";
import { create } from "zustand";
import { getDraft, saveDraft, useStore } from "../store";
import { Cutter } from "./cut";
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
const MAX_SAMPLES = MAX_RECORDING_SECONDS * SAMPLE_RATE;
/** Throwing away more than this may have been a mistake. */
const WORTH_KEEPING = 10 * SAMPLE_RATE;

/** A part of a recording, which is written down while the rest is recorded. */
interface Piece {
  samples: Float32Array;
  text: Promise<string | null>;
}

/** One recording, from the moment that the microphone opens. */
interface Take {
  /** The space where it began. */
  spaceId: SpaceId;
  cutter: Cutter;
  length: number;
  pieces: Piece[];
}

const button = new PressToTalk();
const recorder = new Recorder();
let textBox: TextBox | null = null;
let take: Take | null = null;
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
  recorder.stop();
  set({ phase: "idle", level: 0 });
  const thrown = take!;
  if (thrown.length < WORTH_KEEPING) return;
  toast("The recording was thrown away.", {
    duration: 10_000,
    action: { label: "Keep it", onClick: () => void collect(thrown.spaceId, all(thrown)) },
  });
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
  const current: Take = {
    spaceId: useStore.getState().spaceId,
    cutter: new Cutter(),
    length: 0,
    pieces: [],
  };
  take = current;
  whenOpen = "record";
  set({ phase: "opening" });
  try {
    if (!(await window.brain.askForMicrophone())) throw new DOMException("", "NotAllowedError");
    await recorder.start((samples, loudness) => hear(current, samples, loudness));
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
}

function hear(current: Take, samples: Float32Array, loudness: number): void {
  if (get().phase === "recording") set({ level: Math.min(1, loudness * 8) });
  current.length += samples.length;
  const piece = current.cutter.add(samples, loudness);
  if (piece) current.pieces.push(writeDown(piece));
  if (current.length >= MAX_SAMPLES && get().phase === "recording") {
    button.reset();
    toast(`Recording stopped after ${MAX_RECORDING_SECONDS / 60} minutes.`);
    void stop();
  }
}

function writeDown(samples: Float32Array): Piece {
  const text = window.brain.transcribe(samples).then(
    (words) => {
      // Not needed any more. An hour of sound takes 230 MB.
      piece.samples = new Float32Array();
      return words;
    },
    () => null,
  );
  const piece: Piece = { samples, text };
  return piece;
}

async function stop(): Promise<void> {
  if (get().phase === "opening") whenOpen = "stop";
  if (get().phase !== "recording") return;
  recorder.stop();
  const current = take!;
  if (current.length < MIN_SAMPLES) {
    set({ phase: "idle", level: 0 });
    return;
  }
  set({ phase: "transcribing", level: 0 });
  const pieces = all(current);
  await Promise.all(pieces.map(({ text }) => text));
  // Before the words appear, so that Enter can send them at once.
  set({ phase: "idle" });
  await collect(current.spaceId, pieces);
}

/** Also writes down what came after the last cut. */
function all({ cutter, pieces }: Take): Piece[] {
  return [...pieces, writeDown(cutter.rest())];
}

/** Put the words of all pieces in the text box. What fails can be tried again. */
async function collect(spaceId: SpaceId, pieces: Piece[]): Promise<void> {
  const texts = await Promise.all(pieces.map(({ text }) => text));
  const failed = pieces.filter((_, index) => texts[index] === null);
  const words = texts.filter(Boolean).join(" ");
  if (words) deliver(spaceId, words);
  else if (!failed.length) toast("I didn’t hear any words. Try again?");
  if (!failed.length) return;
  const what = failed.length < pieces.length ? "A part of your recording" : "Your recording";
  toast.error(`${what} could not be written down.`, {
    // It is the only copy.
    duration: Infinity,
    closeButton: true,
    action: {
      label: "Try again",
      onClick: () =>
        void collect(
          spaceId,
          failed.map(({ samples }) => writeDown(samples)),
        ),
    },
  });
}

/** Put the text in the space where the recording began. */
function deliver(spaceId: SpaceId, text: string): void {
  const { spaces } = useStore.getState();
  // The space may have been deleted, and the words belong somewhere.
  const target = spaces.some(({ id }) => id === spaceId) ? spaceId : null;
  if (textBox?.spaceId === target) {
    textBox.insert(text);
    return;
  }
  const draft = getDraft(target).trimEnd();
  saveDraft(target, draft ? `${draft} ${text}` : text);
  toast(
    target === spaceId
      ? "Your words are waiting in the space where you recorded them."
      : "Your words are waiting in the overall graph, because their space is gone.",
  );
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
