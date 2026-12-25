import { MAX_PIECE_SECONDS, SAMPLE_RATE } from "@shared/types";

/** Shorter pieces would take away what the speech model needs to understand a word. */
const MIN_PIECE = 30 * SAMPLE_RATE;
const MAX_PIECE = MAX_PIECE_SECONDS * SAMPLE_RATE;
/** About as long as people stop between two sentences. */
const PAUSE = 0.6 * SAMPLE_RATE;
/** How loud a pause may be, compared with the piece as a whole. */
const PAUSE_LOUDNESS = 0.25;
/** Without a pause, the quietest moment near the end has to do. */
const SEARCH = 30 * SAMPLE_RATE;
const MOMENT = 0.3 * SAMPLE_RATE;

interface Chunk {
  samples: Float32Array;
  loudness: number;
}

/**
 * Cuts a recording into pieces while it is being made. The speech model can
 * only take so much at once, and this way most of it is written down before
 * the person stops talking.
 */
export class Cutter {
  private chunks: Chunk[] = [];
  private length = 0;
  private loudnessSum = 0;
  /** How many samples it has been quiet for. */
  private quiet = 0;

  /** Takes chunks of the same length. Returns a piece when one is complete. */
  add(samples: Float32Array, loudness: number): Float32Array | null {
    this.push({ samples, loudness });
    if (this.length >= MIN_PIECE && this.quiet >= PAUSE) {
      // In the middle of the pause, so that both pieces have some quiet.
      return this.cutAt(this.chunks.length - Math.round(PAUSE / 2 / samples.length));
    }
    if (this.length + samples.length > MAX_PIECE) return this.cutAt(this.quietest(samples.length));
    return null;
  }

  /** What has not been returned yet. */
  rest(): Float32Array {
    return this.cutAt(this.chunks.length);
  }

  private push(chunk: Chunk): void {
    this.chunks.push(chunk);
    this.length += chunk.samples.length;
    this.loudnessSum += chunk.loudness;
    const usual = this.loudnessSum / this.chunks.length;
    this.quiet = chunk.loudness < usual * PAUSE_LOUDNESS ? this.quiet + chunk.samples.length : 0;
  }

  private quietest(chunkLength: number): number {
    const { chunks } = this;
    const width = Math.ceil(MOMENT / chunkLength);
    const first = chunks.length - Math.floor(SEARCH / chunkLength);
    let best = chunks.length;
    let least = Infinity;
    for (let start = first; start + width <= chunks.length; start++) {
      let sum = 0;
      for (let index = start; index < start + width; index++) sum += chunks[index]!.loudness;
      if (sum >= least) continue;
      least = sum;
      best = start + Math.round(width / 2);
    }
    return best;
  }

  private cutAt(index: number): Float32Array {
    const piece = this.chunks.slice(0, index);
    const rest = this.chunks.slice(index);
    this.chunks = [];
    this.length = this.loudnessSum = this.quiet = 0;
    for (const chunk of rest) this.push(chunk);
    const samples = new Float32Array(piece.reduce((sum, chunk) => sum + chunk.samples.length, 0));
    let offset = 0;
    for (const chunk of piece) {
      samples.set(chunk.samples, offset);
      offset += chunk.samples.length;
    }
    return samples;
  }
}
