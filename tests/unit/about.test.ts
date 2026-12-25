import { expect, test } from "vitest";
import { aboutPrompt, aboutSchema, findAbouts, readAbouts } from "../../src/main/graph/about";
import { cutSentences } from "../../src/main/graph/sentences";
import type { Idea } from "../../src/main/graph/split";

const TEXT = "For the podcast, hang up blankets. A tune would be nice. The tap drips.";
const ideas = ["Hang up blankets", "A tune", "Fix the tap"].map((title, index): Idea => {
  const { start, end } = cutSentences(TEXT)[index]!;
  return { kind: "idea", title, notes: [], due: null, passages: [{ start, end }] };
});

test("the model gets the whole talk, and has to answer for each idea", () => {
  const [, { content }] = aboutPrompt(`${TEXT} <|end|>`, ideas) as [unknown, { content: string }];
  expect(content).toContain(TEXT);
  expect(content).toContain("1. Hang up blankets\n2. A tune\n3. Fix the tap");
  expect(content).not.toContain("<|");
  expect(aboutSchema(2)).toMatchObject({ required: ["1", "2"], additionalProperties: false });
});

test("an answer that makes no sense says nothing about an idea", () => {
  expect(readAbouts('{"1": " The  podcast ", "2": 3}', 3)).toEqual(["The podcast", null, null]);
  expect(readAbouts('{"1": "The pod', 2)).toEqual([null, null]);
});

test("a long dump is read in parts, and each idea is in the one that it comes from", async () => {
  const filler = "We talked about this for a very long time and nobody knew what to say. ".repeat(
    80,
  );
  const text = `${TEXT}\n${filler}\nThe boat leaks.`;
  const start = text.indexOf("The boat");
  const boat = { ...ideas[0]!, title: "Leaking boat", passages: [{ start, end: text.length }] };
  const asked: string[] = [];
  const abouts = await findAbouts(text, [boat, ...ideas], (prompt) => {
    const { content } = prompt.at(-1)!;
    asked.push(content);
    const titles = content.match(/^\d+\. .+$/gm)!;
    return Promise.resolve(
      JSON.stringify(Object.fromEntries(titles.map((line) => line.split(". ")))),
    );
  });
  // In the order of the ideas, whatever part they were in.
  expect(abouts).toEqual(["Leaking boat", "Hang up blankets", "A tune", "Fix the tap"]);
  expect(asked).toHaveLength(2);
  expect(asked[0]).not.toContain("boat");
  expect(asked[1]).not.toContain("podcast");
});
