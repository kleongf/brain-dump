import { describe, expect, test } from "vitest";
import { byDay, nameOfDay } from "../../src/renderer/src/chat/byDay";
import { Cutter } from "../../src/renderer/src/chat/cut";
import { readBlocks } from "../../src/renderer/src/chat/format";
import { type Entry, MAX_PIECE_SECONDS, SAMPLE_RATE } from "../../src/shared/types";

const CHUNK = 512;

/** Each sample tells its place, so that nothing can get lost unnoticed. */
function cut(seconds: number, loudness: (second: number) => number): Float32Array[] {
  const cutter = new Cutter();
  const pieces: Float32Array[] = [];
  for (let start = 0; start < seconds * SAMPLE_RATE; start += CHUNK) {
    const chunk = Float32Array.from({ length: CHUNK }, (_, index) => start + index);
    const piece = cutter.add(chunk, loudness(start / SAMPLE_RATE));
    if (piece) pieces.push(piece);
  }
  pieces.push(cutter.rest());
  return pieces;
}

describe("Cutter", () => {
  test.each([
    ["steady sound", () => 0.2],
    ["silence", () => 0],
    ["pauses", (second: number) => (second % 7 < 1 ? 0.005 : 0.2)],
    ["a loud room", (second: number) => (second % 7 < 1 ? 0.12 : 0.2)],
  ])("keeps every sample of %s, in pieces that fit", (_, loudness) => {
    const pieces = cut(400, loudness);
    let next = 0;
    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(MAX_PIECE_SECONDS * SAMPLE_RATE);
      expect(piece[0]).toBe(next);
      next += piece.length;
      expect(piece.at(-1)).toBe(next - 1);
    }
    expect(next).toBeGreaterThanOrEqual(400 * SAMPLE_RATE);
  });

  test("cuts inside a pause, also when the room is loud", () => {
    for (const quiet of [0.005, 0.12]) {
      const pieces = cut(400, (second) => (second % 7 < 1 ? quiet : 0.2));
      expect(pieces.length).toBeGreaterThan(3);
      for (const piece of pieces.slice(1)) expect((piece[0]! / SAMPLE_RATE) % 7).toBeLessThan(1);
    }
  });
});

describe("readBlocks", () => {
  test("half-written marks do not show", () => {
    expect(readBlocks("One **bo")).toEqual([{ type: "text", words: [{ text: "One bo" }] }]);
    expect(readBlocks("One **")).toEqual([{ type: "text", words: [{ text: "One " }] }]);
  });

  test("a list goes on after an empty line, and points can lie inside points", () => {
    const [list, ...others] = readBlocks("1. one\n   - inside\n\n2) two\n10. ten");
    expect(others).toEqual([]);
    expect(list).toMatchObject({
      items: [
        { number: 1, depth: 0 },
        { number: null, depth: 1 },
        { number: 2, depth: 0 },
        { number: 10, depth: 0 },
      ],
    });
  });

  test("plain text stays as it is", () => {
    for (const text of [
      "a_b_c and 2*3*4",
      "Minus -5 degrees",
      "#hashtag",
      "[x] and [1",
      "1.5 kg",
    ]) {
      expect(readBlocks(text)).toEqual([{ type: "text", words: [{ text }] }]);
    }
  });
});

test("entries are grouped by the day on the wall", () => {
  const at = (...time: [number, number, number, number]) =>
    ({ createdAt: new Date(...time).getTime() }) as Entry;
  const days = byDay([at(2026, 11, 24, 0), at(2026, 11, 24, 23), at(2026, 11, 25, 0)]);
  expect(days.map(({ day, entries }) => [day, entries.length])).toEqual([
    ["2026-12-24", 2],
    ["2026-12-25", 1],
  ]);
  const now = new Date(2026, 0, 1, 9);
  expect(nameOfDay("2026-01-01", now)).toBe("Today");
  expect(nameOfDay("2025-12-31", now)).toBe("Yesterday");
  expect(nameOfDay("2025-12-14", now)).toBe("Sunday, December 14, 2025");
});
