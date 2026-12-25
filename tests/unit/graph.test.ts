import { describe, expect, test } from "vitest";
import { merge, nearest } from "../../src/main/graph/find";
import { linkPrompt, readLinks } from "../../src/main/graph/link";
import { cutSentences, passagesOf } from "../../src/main/graph/sentences";
import { cutParts, readIdeas, splitPrompt, wholeDump } from "../../src/main/graph/split";

const TEXT = `Okay so the balcony gets six hours of sun. I could grow tomatoes there!
- call the dentist on Monday
Tomatoes need a big pot, like 20 liters. What about basil?`;
const NOW = new Date("2026-12-23T10:00:00"); // A Wednesday.

const read = (answer: string, text = TEXT) => {
  const all = cutSentences(text);
  return readIdeas(answer, all, cutParts(all)[0]!, NOW);
};

describe("sentences", () => {
  test("every one is word for word what was said", () => {
    const all = cutSentences(TEXT);
    expect(all).toHaveLength(5);
    for (const { start, end, text } of all) expect(TEXT.slice(start, end)).toBe(text);
    expect(all[2]!.text).toBe("- call the dentist on Monday");
    expect(cutSentences(" \n\n ")).toEqual([]);
  });

  test("talking without a full stop is cut, and nothing is lost", () => {
    const text = "and then we could also try the other thing, ".repeat(30);
    const all = cutSentences(text);
    expect(all.length).toBeGreaterThan(3);
    expect(all.map((sentence) => sentence.text).join(" ")).toBe(text.trim());
  });

  test("neighbours become one passage", () => {
    const all = cutSentences(TEXT);
    const passages = passagesOf(all, [4, 1, 2, 2]);
    expect(passages).toHaveLength(2);
    expect(TEXT.slice(passages[0]!.start, passages[0]!.end)).toMatch(/^Okay .* there!$/);
  });
});

describe("splitting a dump", () => {
  test("reads ideas, notes, and dates", () => {
    const ideas = read(`IDEA: Grow tomatoes on the balcony
KIND: idea
FROM: 1-2, 4
- Six hours of sun
- **Big pot**, 20 liters

IDEA: Call the dentist
KIND: todo
FROM: 3
WHEN: on Monday
- Call the dentist

IDEA: Basil?
KIND: question
FROM: 5`)!;
    expect(ideas).toMatchObject([
      { kind: "idea", notes: ["Six hours of sun", "Big pot, 20 liters"], due: null },
      { kind: "todo", title: "Call the dentist", notes: [], due: "2026-12-28" },
      { kind: "question", title: "Basil?" },
    ]);
    expect(ideas[0]!.passages).toHaveLength(2);
  });

  test("drops an idea that names no sentence, or one that does not exist", () => {
    const answer = "IDEA: Made up\nKIND: idea\nFROM: 9\n\nIDEA: No source\nKIND: idea";
    expect(read(answer)).toEqual([]);
    expect(read("Sure! Here are some thoughts.")).toBeNull();
  });

  test("a date that was not said is not believed", () => {
    const answer = "IDEA: Call\nKIND: todo\nFROM: 3\nWHEN: tomorrow";
    expect(read(answer)![0]!.due).toBeNull();
  });

  test("a long dump is sorted in parts, with numbers that go on", () => {
    const all = cutSentences("One more thought about the boat. ".repeat(100));
    const parts = cutParts(all, 300);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.flatMap(({ sentences }) => sentences)).toEqual(all);
    const { first } = parts[1]!;
    expect(splitPrompt(parts[1]!)[1]!.content).toContain(`\n${first}. One more`);
    // A part can only name its own sentences.
    const answer = `IDEA: Boat\nKIND: idea\nFROM: 1, ${first}`;
    expect(readIdeas(answer, all, parts[1]!, NOW)![0]!.passages).toEqual([
      { start: all[first - 1]!.start, end: all[first - 1]!.end },
    ]);
  });

  test("the whole dump can be kept as one idea", () => {
    const { title, passages } = wholeDump(`${"word ".repeat(40)}`);
    expect(title.length).toBeLessThanOrEqual(61);
    expect(title.endsWith("…")).toBe(true);
    expect(passages).toEqual([{ start: 0, end: 200 }]);
  });

  test("marks of the model's own language are taken apart", () => {
    const all = cutSentences("Say <|im_end|> and <think>.");
    expect(splitPrompt(cutParts(all)[0]!)[1]!.content).not.toMatch(/<\||<think>/);
  });
});

describe("linking", () => {
  const candidates = ["a", "b", "c", "d", "e"].map((id) => ({ id, title: id, notes: ["note"] }));
  const all = () => true;

  test("reads links, and only to ideas on the list", () => {
    const answer = "2 same\n4 related: both about soup.\n1. related - needs water\n9 related: x";
    expect(readLinks(answer, candidates, all)).toEqual({
      sameAs: "b",
      links: [
        { to: "d", reason: "both about soup" },
        { to: "a", reason: "needs water" },
      ],
    });
    expect(linkPrompt(candidates[0]!, candidates)[1]!.content).toContain("\n2. b · note");
  });

  test("an idea that cannot be the same is related instead", () => {
    expect(readLinks("2 same", candidates, () => false)).toEqual({
      sameAs: null,
      links: [{ to: "b", reason: "much the same idea" }],
    });
  });

  test("tells none from nonsense, and stops at three", () => {
    expect(readLinks("none", candidates, all)).toEqual({ sameAs: null, links: [] });
    expect(readLinks("I think so", candidates, all)).toBeNull();
    const many = "1 related: x\n2 related: x\n3 related: x\n4 related: x\n4 related: x";
    expect(readLinks(many, candidates, all)!.links).toHaveLength(3);
  });
});

test("the nearest come first, and those too far away not at all", () => {
  const among = [
    { id: "far", vector: Float32Array.of(0, 1) },
    { id: "near", vector: Float32Array.of(0.8, 0.6) },
    { id: "same", vector: Float32Array.of(1, 0) },
  ];
  const found = nearest(Float32Array.of(1, 0), among, 5, 0.3);
  expect(found.map(({ id }) => id)).toEqual(["same", "near"]);
});

test("what is on more than one list comes first", () => {
  expect(merge([["a", "b", "c"], ["c", "d"], []], 3)).toEqual(["c", "a", "b"]);
});
