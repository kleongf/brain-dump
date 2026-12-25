import { SAMPLE_RATE } from "@shared/types";

/** Passes on what the microphone hears, as 16 kHz mono samples. */
export class Recorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;

  /** Resolves once sound is arriving. The loudness goes from 0 to 1. */
  async start(onSound: (samples: Float32Array, loudness: number) => void): Promise<void> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true },
      });
      this.context = new AudioContext({ sampleRate: SAMPLE_RATE });
      await this.context.audioWorklet.addModule("./recorder-worklet.js");
      const source = this.context.createMediaStreamSource(this.stream);
      const recorder = new AudioWorkletNode(this.context, "recorder", {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      const { context } = this;
      await new Promise<void>((resolve) => {
        recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
          // Some may still be on its way after stopping.
          if (this.context !== context) return;
          let sum = 0;
          for (const sample of data) sum += sample * sample;
          onSound(data, Math.sqrt(sum / data.length));
          resolve();
        };
        source.connect(recorder);
      });
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  /** Turns the microphone off. */
  stop(): void {
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    void this.context?.close();
    this.stream = null;
    this.context = null;
  }
}
