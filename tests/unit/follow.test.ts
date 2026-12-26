import { expect, test } from "vitest";
import { BrainStore } from "../../src/main/db";
import { askPrompt } from "../../src/main/graph/ask";
import {
  leans,
  leansPrompts,
  meantPrompt,
  meantSchema,
  readMeant,
  readTalk,
} from "../../src/main/graph/follow";
import { namedIn, renumber } from "../../src/shared/mentions";
import type { GraphNode } from "../../src/shared/types";

const node = (id: string, title: string): GraphNode => ({
  id,
  title,
  spaceId: null,
  kind: "idea",
  about: null,
  address: null,
  notes: [],
  findings: [],
  mentions: 0,
  done: false,
  due: null,
  edited: false,
  place: null,
  createdAt: 0,
  updatedAt: 0,
});
const pond = node("a", "Dig a pond");
const trees = node("b", "Plant trees");
const bench = node("c", "Build a bench");

const TURNS = [
  { question: "The garden?", answer: "A pond [2], and a bench [1].", found: [bench, pond] },
  // One idea was deleted since, and one was found but never named.
  {
    question: "More?",
    answer: "Trees [3], a gate [1], a pond [2].",
    found: [null, pond, trees, bench],
  },
];

test("ideas count in the order in which an answer names them", () => {
  expect(namedIn("Trees [3, 1], and again [3]. Not [9] or [0], but [2].", 3)).toEqual([3, 1, 2]);
  expect(
    renumber("Trees [3, 1], a gate [2].", (number) => (number === 2 ? null : number + 1)),
  ).toBe("Trees [4, 2], a gate.");
});

test("the last answer comes first, and no idea twice", () => {
  const talk = readTalk(TURNS);
  expect(talk.ideas.map(({ id }) => id)).toEqual(["b", "a", "c"]);
  expect(talk.last).toBe(2);
  const { content } = meantPrompt(talk, "the second one? <|end|>").at(-1)!;
  expect(content).toContain("They asked: The garden?\nThe answer: A pond [2], and a bench [3].");
  expect(content).toContain("The answer: Trees [1], a gate, a pond [2].");
  expect(content).toContain("The ideas of the last answer:\n1. Plant trees\n2. Dig a pond\n");
  expect(content).toContain("Ideas from before that:\n3. Build a bench");
  expect(content).not.toContain("<|");
  const asked = leansPrompts(talk, "why?").map((prompt) => prompt.at(-1)!.content);
  expect(asked.map((content) => content.match(/They asked/g)?.length ?? 0)).toEqual([2, 1, 0]);
  for (const content of asked) expect(content).toContain("They type now: why?");
  expect([leans([0.7, 0.2, 0.6]), leans([0.6, 0.1, 0.2])]).toEqual([true, false]);
});

test("an answer that names no idea counts all that were found", () => {
  const { ideas } = readTalk([{ question: "?", answer: "Both.", found: [bench, null, pond] }]);
  expect(ideas).toEqual([bench, pond]);
});

test("the model can only point at ideas that are there", () => {
  const talk = readTalk(TURNS);
  expect(meantSchema(talk)).toMatchObject({
    properties: { ideas: { items: { enum: [1, 2, 3] } } },
  });
  expect(meantSchema(readTalk([{ question: "?", answer: "Nothing.", found: [] }]))).toMatchObject({
    properties: { ideas: { maxItems: 0 } },
  });
  const read = (written: string) => readMeant(written, talk, "that one?");
  const wrote = (wants: string, ideas: number[]) =>
    read(JSON.stringify({ wants, ideas, question: " A  pond? " }));
  expect(wrote("these", [2, 2])).toEqual({ wants: "these", ideas: [pond], question: "A pond?" });
  expect(wrote("others", [2]).ideas).toEqual([]);
  // With no idea named, the whole last answer is meant.
  expect(wrote("again", []).ideas).toEqual([trees, pond]);
  expect(read('{"wants": "these", "ideas": [2], "ques')).toEqual({
    wants: "these",
    ideas: [],
    question: "that one?",
  });
});

test("only the same answer in another way comes with what was said before", () => {
  expect(askPrompt("Ponds?", [pond]).at(-1)!.content).toBe(
    "Their ideas:\n1. Dig a pond\n\nTheir question: Ponds?",
  );
  const talk = readTalk(TURNS);
  const { content } = askPrompt("The garden, shorter?", [pond], talk).at(-1)!;
  // The numbers fit the ideas that it gets now.
  expect(content).toContain("The answer: Trees, a gate, a pond [1].");
  expect(content).toContain("Their question: The garden, shorter?");
});

test("what was asked before is remembered for each space", () => {
  const store = new BrainStore(":memory:");
  const work = store.createSpace("Work").id;
  const ask = (text: string, answer: string, spaceId: string | null = null) => {
    const entry = store.addEntry("question", spaceId, text);
    store.saveEntry({ ...entry, status: "done", answer });
    return entry;
  };
  ask("one", "1");
  ask("two", "2");
  ask("stopped before the first word", "");
  ask("elsewhere", "3", work);
  store.addEntry("dump", null, "A thought.");
  const now = ask("three", "4");
  ask("later", "5");
  expect(store.questionsBefore(now, 9).map(({ text }) => text)).toEqual(["one", "two"]);
  expect(store.questionsBefore(now, 1).map(({ text }) => text)).toEqual(["two"]);
  store.close();
});
