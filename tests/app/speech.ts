import type { Page } from "@playwright/test";

const RATE = 16_000;
const WORD = 0.25 * RATE;
/** A word is this many parts, loud for a 1 and soft for a 0. */
const PARTS = 10;
const GAP = 0.15 * RATE;
export const WORDS_PER_SENTENCE = 8;

/**
 * A recording in which the loudness of each word tells its number, which the
 * pretend speech model can write down (see tests/fakes/transcriber.py). Like in
 * a real room, it is never quite silent.
 */
export function speech(words: number, pauseSeconds: number): Float32Array {
  const pause = pauseSeconds * RATE;
  const sentences = Math.floor(words / WORDS_PER_SENTENCE);
  const samples = new Float32Array(words * (WORD + GAP) + (sentences + 1) * pause);
  for (let index = 0; index < samples.length; index++) {
    samples[index] = 0.01 * Math.sin(index * 12.9898);
  }
  let start = 0;
  for (let word = 0; word < words; word++) {
    if (word % WORDS_PER_SENTENCE === 0) start += pause;
    for (let index = 0; index < WORD; index++) {
      const loud = (word >> Math.floor((index / WORD) * PARTS)) & 1;
      samples[start + index]! += (loud ? 0.4 : 0.2) * Math.sin(((index + 0.5) * Math.PI) / 8);
    }
    start += WORD + GAP;
  }
  return samples;
}

/**
 * Makes the microphone play this recording as fast as the app can take it. All
 * of the app's own code runs, but minutes of talking take a second.
 */
export async function hearFast(
  page: Page,
  samples: Float32Array,
  /** It starts over until then. */
  seconds = samples.length / RATE,
): Promise<void> {
  await page.evaluate(
    ({ base64, rate, length }) => {
      const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
      const all = new Float32Array(bytes.buffer);
      const buffer = new AudioBuffer({ length: all.length, sampleRate: rate });
      buffer.copyToChannel(all, 0);
      navigator.mediaDevices.getUserMedia = () => Promise.resolve(new MediaStream());
      class FastContext extends OfflineAudioContext {
        constructor() {
          super(1, length, rate);
        }
        createMediaStreamSource(): AudioNode {
          const source = new AudioBufferSourceNode(this, { buffer, loop: true });
          source.start();
          const connect = source.connect.bind(source) as (to: AudioNode) => AudioNode;
          source.connect = ((to: AudioNode) => {
            connect(to);
            void this.startRendering();
            return to;
          }) as typeof source.connect;
          return source;
        }
        close(): Promise<void> {
          return Promise.resolve();
        }
      }
      // Sound is still on its way to the app when the context says that it is done.
      class CountingNode extends AudioWorkletNode {
        constructor(...args: ConstructorParameters<typeof AudioWorkletNode>) {
          super(...args);
          let left = length;
          this.port.addEventListener("message", ({ data }: MessageEvent<Float32Array>) => {
            left -= data.length;
            // The rest would not fill another chunk, so it never comes.
            if (left < data.length) document.body.setAttribute("data-heard", "");
          });
        }
      }
      document.body.removeAttribute("data-heard");
      window.AudioWorkletNode = CountingNode;
      window.AudioContext = FastContext as unknown as typeof AudioContext;
    },
    {
      base64: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString(
        "base64",
      ),
      rate: RATE,
      length: seconds * RATE,
    },
  );
}
