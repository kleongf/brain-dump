import { expect, test } from "vitest";
import type { GraphNode } from "../../src/shared/types";
import { DUMPS, LINKS, NONSENSE, QUESTIONS } from "./dumps";
import { judge, madeUp, match } from "./score";

const node = (title: string, ...notes: string[]) =>
  ({ id: title, title, notes: notes.map((text) => ({ id: text, text })) }) as GraphNode;

test("every idea that the trial speaks of exists, and its words were said", () => {
  const ids = DUMPS.flatMap(({ ideas }) => ideas.map(({ id }) => id));
  expect(DUMPS).toHaveLength(30);
  expect(new Set(ids).size).toBe(ids.length);
  const named = [...LINKS.flat(), ...NONSENSE.flat(), ...QUESTIONS.flatMap(([, , all]) => all)];
  expect(named.filter((id) => !ids.includes(id))).toEqual([]);
  for (const { ideas, text } of DUMPS) {
    for (const { id, words } of ideas) expect(text, id).toMatch(words);
  }
});

test("two ideas do not share a node if there is one for each", () => {
  const nodes = [node("Kiln costs", "ask Petra"), node("Ask Petra")];
  const found = match(
    [
      { id: "k", words: /kiln|petra/i },
      { id: "p", words: /petra/i },
    ],
    nodes,
  );
  expect([found.get("k")?.title, found.get("p")?.title]).toEqual(["Kiln costs", "Ask Petra"]);
  expect(match([{ id: "x", words: /soup/ }], nodes).size).toBe(0);
});

test("links are judged by what they join", () => {
  expect(judge(["kiln"], ["firing"])).toBe("good");
  expect(judge(["mum"], ["passport"])).toBe("bad");
  expect(judge(["kiln"], [])).toBe("look");
});

test("finds words that were never said", () => {
  expect(madeUp("Raise the counters by 10 cm", "the counter is too low, raise it")).toEqual(["10"]);
  expect(madeUp("Hire an architect", "the counter is too low")).toEqual(["hire", "archi"]);
});
