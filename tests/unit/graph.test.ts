import { describe, expect, test } from "vitest";
import {
  answersTo,
  chooseAnswers,
  meaningOf,
  merge,
  nearest,
  toCompare,
} from "../../src/main/graph/find";
import {
  chooseLinks,
  closeness,
  gradeOf,
  gradePrompt,
  rate,
  readReason,
  reasonPrompt,
  sameName,
  yesOf,
} from "../../src/main/graph/link";
import { missed, missedPrompt } from "../../src/main/graph/missed";
import { cutSentences, passagesOf } from "../../src/main/graph/sentences";
import {
  cutParts,
  ideasSchema,
  joinIdeas,
  readIdeas,
  splitPrompt,
  wholeDump,
  withoutRepeats,
} from "../../src/main/graph/split";
import { checkTodos } from "../../src/main/graph/todo";
import type { PromptMessage } from "../../src/main/llm";

const TEXT = `Okay so the balcony gets six hours of sun. I could grow tomatoes there!
- call the dentist on Monday
Tomatoes need a big pot, like 20 liters. What about basil?`;
const NOW = new Date("2026-12-23T10:00:00"); // A Wednesday.

/** An idea as the model writes it. */
const idea = (title: string, sentences: number[], more: object = {}) => ({
  sentences,
  title,
  kind: "idea",
  when: null,
  notes: [],
  ...more,
});
const answerOf = (...ideas: object[]) => JSON.stringify({ ideas }).replaceAll("},{", "}, {");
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

  test("a name after a title such as Ms. stays with it", () => {
    const text = "I miss Ms. Albrecht from school. I saw Dr. Weber vs. St. Pauli. Fine. Call Mr.";
    expect(cutSentences(text).map((sentence) => sentence.text)).toEqual([
      "I miss Ms. Albrecht from school.",
      "I saw Dr. Weber vs. St. Pauli.",
      "Fine.",
      "Call Mr.",
    ]);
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
    const ideas = read(
      answerOf(
        idea("Grow tomatoes on the balcony", [1, 2, 4], {
          notes: ["Six hours of sun", "**Big pot**, 20 liters", "Six hours of sun"],
        }),
        idea("Call the dentist", [3], {
          kind: "todo",
          when: "on Monday",
          notes: ["Call the dentist."],
        }),
        idea("Basil?", [5], { kind: "question" }),
      ),
    )!;
    expect(ideas).toMatchObject([
      { kind: "idea", notes: ["Six hours of sun", "Big pot, 20 liters"], due: null },
      { kind: "todo", title: "Call the dentist", notes: [], due: "2026-12-28" },
      { kind: "question", title: "Basil?" },
    ]);
    expect(ideas[0]!.passages).toHaveLength(2);
  });

  test("an answer that was cut off keeps the ideas that are done", () => {
    const whole = answerOf(
      idea("Tomatoes", [1], { notes: ["Six hours of sun"] }),
      idea("Basil", [5], { notes: ["What about it?"] }),
      idea("Dentist", [3]),
    );
    const titles = (answer: string) => read(answer)?.map(({ title }) => title);
    expect(titles(whole.slice(0, -20))).toEqual(["Tomatoes", "Basil"]);
    expect(titles(whole.slice(0, 40))).toBeUndefined();
    expect(titles("Sure! Here are some thoughts.")).toBeUndefined();
    expect(titles(answerOf())).toEqual([]);
  });

  test("the model has to name sentences of this part", () => {
    const [part] = cutParts(cutSentences(TEXT));
    const text = JSON.stringify(ideasSchema(part!));
    expect(text).toContain('"minimum":1,"maximum":5');
    expect(text).toContain('"required":["sentences","title","kind","when","notes"]');
    expect(text).toContain('"required":["things","ideas"]');
  });

  test("a date that was not said is not believed", () => {
    const due = (sentence: number) =>
      read(answerOf(idea("Do it", [sentence], { kind: "todo", when: "tomorrow" })))![0]!.due;
    expect(due(4)).toBeNull();
    // What was said wins.
    expect(due(3)).toBe("2026-12-28");
  });

  test("a day that the model left out is still found, if it is the only one", () => {
    const due = (said: string, title = "Call", kind = "todo") =>
      read(answerOf(idea(title, [1], { kind })), said)![0]!.due;
    expect(due("I need to call the dentist on Monday")).toBe("2026-12-28");
    expect(due("Call Ben tomorrow at 5")).toBe("2026-12-24");
    expect(due("I need to call now, or at 5")).toBeNull();
    // The first of March would be too early or too late.
    expect(due("My passport runs out in March")).toBeNull();
    expect(due("Call Mia to thank her for last Friday")).toBeNull();
    const two = "Buy it before Monday, since Mia comes on Tuesday";
    expect(due(two)).toBeNull();
    expect(due(two, "Buy it before Monday")).toBe("2026-12-28");
    expect(due("The party is on Monday", "Party", "idea")).toBeNull();
    // No day at all, or not one certain day.
    expect(due("Look up how it was done in the 1920s")).toBeNull();
    expect(due("Fire the kiln every Friday")).toBeNull();
    expect(due("Fire the kiln on Friday nights")).toBeNull();
    expect(due("Fire the kiln on Friday night")).toBe("2026-12-25");
  });

  test("a long dump is sorted in parts, with numbers that go on", () => {
    const all = cutSentences("One more thought about the boat. ".repeat(100));
    const parts = cutParts(all, 300);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.flatMap(({ sentences }) => sentences)).toEqual(all);
    const { first } = parts[1]!;
    expect(splitPrompt(parts[1]!)[1]!.content).toContain(`\n${first}. One more`);
    // A part can only name its own sentences.
    const answer = answerOf(idea("Boat", [1, first]));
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

describe("what the model left out", () => {
  const all = cutSentences(TEXT);
  const [part] = cutParts(all);
  const answer = answerOf(
    idea("Grow tomatoes on the balcony", [1, 2, 4], {
      notes: ["The balcony gets six hours of sun"],
    }),
  );
  const ideas = readIdeas(answer, all, part!, NOW)!;

  test("is found, whether or not an idea names its sentence", () => {
    // 3 is nowhere, and 4 is named, but not written down. "What about basil?"
    // is too short to ask again.
    expect(missed(part!, ideas)).toEqual([3, 4]);
    const [, , before, last] = missedPrompt(part!, answer, [3, 4]);
    expect(before!.content).toBe(answer);
    expect(last!.content).toContain("\n4. Tomatoes need a big pot, like 20 liters.\n");
  });

  test("joins the idea with the same name, or becomes a new one", () => {
    const more = readIdeas(
      answerOf(
        idea("grow tomatoes on the balcony", [4], {
          notes: ["They need a big pot, like 20 liters", "The balcony gets six hours of sun"],
        }),
        idea("Call the dentist", [3], { kind: "todo" }),
      ),
      all,
      part!,
      NOW,
    )!;
    const whole = joinIdeas(all, ideas, more);
    expect(whole).toMatchObject([
      {
        title: "Grow tomatoes on the balcony",
        notes: ["The balcony gets six hours of sun", "They need a big pot, like 20 liters"],
      },
      { title: "Call the dentist", due: "2026-12-28" },
    ]);
    expect(missed(part!, whole)).toEqual([]);
  });
});

describe("todos are checked one by one", () => {
  const text = "Friday nights could be date nights, bring your own wine. I need a kiln. Call Ben.";
  const all = cutSentences(text);
  const check = (...ideas: object[]) =>
    checkTodos(read(answerOf(...ideas), text)!, all, ([, user]) =>
      Promise.resolve(user!.content.includes("The thing: Call") ? 0.9 : 0.1),
    );

  test("what is no todo becomes an idea", async () => {
    const [kiln, ben] = await check(
      idea("The kiln", [2], { kind: "todo", when: "Friday" }),
      idea("Call Ben", [3], { kind: "todo" }),
    );
    expect(kiln).toMatchObject({ kind: "idea", due: null });
    expect(ben).toMatchObject({ kind: "todo" });
  });

  test("or goes, if another idea already says it", async () => {
    const dates = idea("Date nights", [1], {
      notes: ["Friday nights", "Bring your own wine", "I need a kiln"],
    });
    const wine = idea("Bring your own wine", [1], { kind: "todo", notes: ["On Friday nights"] });
    // Says the same, but came from another sentence.
    const kiln = idea("Kiln", [2], { kind: "todo" });
    const titles = (ideas: { title: string }[]) => ideas.map(({ title }) => title);
    expect(titles(await check(dates, wine, kiln))).toEqual(["Date nights", "Kiln"]);
    // One of two that say the same has to stay.
    expect(await check(wine, { ...wine, title: "Bring wine" })).toHaveLength(1);
  });
});

test("a note that is in two ideas stays in the smaller one", () => {
  const ideas = read(
    answerOf(
      idea("Balcony", [1, 2, 3], { notes: ["Six hours of sun", "Call the dentist on Monday"] }),
      idea("Dentist", [3], { kind: "todo", notes: ["call the dentist on Monday."] }),
    ),
  )!;
  expect(withoutRepeats(ideas).map(({ notes }) => notes)).toEqual([
    ["Six hours of sun"],
    ["call the dentist on Monday."],
  ]);
});

describe("linking", () => {
  const tomatoes = { title: "Grow tomatoes", notes: ["Six hours of sun", "Needs big pots"] };
  const pots = { title: "Buy pots", notes: ["Clay ones dry out"] };

  test("the new idea is read first, and only once for all the others", () => {
    const [system, user] = gradePrompt(tomatoes, pots);
    expect(system!.content).toContain("one digit");
    expect(user!.content).toBe(
      "Idea A: Grow tomatoes · Six hours of sun · Needs big pots\nIdea B: Buy pots · Clay ones dry out\nAnswer:",
    );
  });

  test("the model is told what they were talking about, except for the reason", () => {
    const about = [{ ...tomatoes, about: "Balcony" }, pots] as const;
    expect(gradePrompt(...about)[1]!.content).toMatch(/^Idea A \(Balcony\): Grow.*\nIdea B: Buy/);
    expect(reasonPrompt(...about)[1]!.content).toMatch(/^Idea A: Grow/);
    expect(meaningOf(about[0])).toMatch(/^Balcony\nGrow tomatoes\nSix/);
    expect(meaningOf(pots)).toBe("Buy pots\nClay ones dry out");
  });

  test("ideas with the same name are the same, unless they are about something else", () => {
    const list = (about: string | null) => ({ title: "The list", notes: [], about });
    expect(sameName({ title: "Buy pots!", notes: [] }, pots)).toBe(true);
    expect(sameName(list("Party"), list("party"))).toBe(true);
    expect(sameName(list("Party"), list(null))).toBe(true);
    expect(sameName(list("Party"), list("Books"))).toBe(false);
  });

  test("a grade is the average of what the model might have said", () => {
    expect(gradeOf({ 3: 0.5, 2: 0.25, 1: 0.25, the: 0.1 })).toBeCloseTo(2.25);
    expect(gradeOf({ the: 0.9 })).toBe(0);
    expect(yesOf({ yes: 0.2, no: 0.6 })).toBeCloseTo(0.25);
    expect(yesOf({})).toBe(0);
  });

  test("only close ideas are linked, but one that is alone still gets its best link", () => {
    const rated = (...all: number[]) => all.map((closeness) => ({ closeness }));
    expect(chooseLinks(rated(4.7, 6, 4.3, 5, 4.9))).toEqual(rated(6, 5, 4.9));
    expect(chooseLinks(rated(3, 4.3, 4.4))).toEqual(rated(4.4));
    expect(chooseLinks(rated(3, 1))).toEqual([]);
    expect(chooseLinks([])).toEqual([]);
    // Alike in words only, or only by the model's word.
    expect(chooseLinks(rated(closeness(0.6, 0.5), closeness(0.2, 2.5)))).toEqual([]);
  });

  test("ideas about something else are compared as well, however large a topic is", () => {
    const at = (id: string, likeness: number) => ({
      id,
      vector: new Float32Array([likeness, Math.sqrt(1 - likeness ** 2)]),
    });
    const topic = Array.from({ length: 12 }, (_, index) => at(`same-${index}`, 0.9 - index / 100));
    const others = [0.5, 0.3, 0.6, 0.1].map((likeness) => at(`other-${likeness}`, likeness));
    const same = new Set(topic.map(({ id }) => id));
    const vector = new Float32Array([1, 0]);
    const ids = (among: typeof topic, isSame = same) =>
      toCompare(vector, among, isSame).map(({ id }) => id);
    const nearest = topic.slice(0, 8).map(({ id }) => id);
    expect(ids([...others, ...topic])).toEqual([...nearest, "other-0.6", "other-0.5", "other-0.3"]);
    // None comes twice.
    expect(ids(topic, new Set())).toEqual(nearest);
  });

  test("ideas about different things are linked if one helps with the other", async () => {
    const sauce = { title: "Tomato sauce", notes: [], about: "Winter" };
    const balcony = { ...tomatoes, about: "Balcony" };
    const asked: string[] = [];
    const say = (grade: number, there: number, back: number) => {
      asked.length = 0;
      return (prompt: PromptMessage[]) => {
        const text = prompt[1]!.content;
        asked.push(text);
        if (prompt[0]!.content.includes("one digit")) return Promise.resolve({ [grade]: 1 });
        const yes = text.startsWith("Idea A: Tomato sauce") ? there : back;
        return Promise.resolve({ yes, no: 1 - yes });
      };
    };
    expect(await rate(sauce, balcony, 0.4, say(2, 0.9, 0.5))).toEqual({ closeness: 4, helps: 0.7 });
    // What they are about stays out of that question.
    expect(asked[1]).toMatch(/^Idea A: Tomato sauce\nIdea B: Grow tomatoes/);
    expect(asked[2]).toMatch(/^Idea A: Grow tomatoes/);
    // Not asked about what has nothing to do with it, or is about the same thing.
    expect(await rate(sauce, balcony, 0.4, say(0, 1, 1))).toEqual({ closeness: 2 });
    const jars = { ...pots, about: "winter" };
    expect(await rate(sauce, jars, 0.4, say(3, 1, 1))).toEqual({ closeness: 5 });
    expect(asked).toHaveLength(1);
    // Nor a second time, if that could not change anything.
    expect(await rate(sauce, balcony, 0.4, say(2, 0.1, 1))).toEqual({ closeness: 4 });
    expect(asked).toHaveLength(2);
    expect(await rate(sauce, balcony, 0.6, say(2, 0.1, 1))).toEqual({ closeness: 5, helps: 0.55 });
  });

  test("the best of those that help is linked, and one that does not help never is", () => {
    const [far, helpful, less] = [
      { closeness: 3 },
      { closeness: 3.5, helps: 0.8 },
      { closeness: 3.9, helps: 0.6 },
    ];
    expect(chooseLinks([far, less, helpful])).toEqual([helpful]);
    const close = [7, 6, 5].map((closeness) => ({ closeness }));
    expect(chooseLinks([helpful, ...close])).toEqual([close[0], close[1], helpful]);
    // More than one, if they surely help. At least one place stays for what is close.
    const sure = [0.9, 0.95, 0.85].map((helps) => ({ closeness: 3, helps }));
    expect(chooseLinks([helpful, ...sure])).toEqual([sure[1], sure[0]]);
    expect(chooseLinks([...sure, ...close])).toEqual([close[0], sure[1], sure[0]]);
    expect(chooseLinks([{ closeness: 5.5, helps: 0.2 }, close[2]!])).toEqual([close[2]]);
    expect(chooseLinks([{ closeness: 5.5, helps: 0.4 }])).toHaveLength(1);
    expect(chooseLinks([{ closeness: 3.9, helps: 0.4 }])).toEqual([]);
  });

  test("a link says what both ideas are about", () => {
    const read = (answer: string) => readReason(answer, tomatoes, pots);
    expect(read("Pots for the tomatoes.\nBecause")).toBe("both about pots for the tomatoes");
    expect(read("Both are about pot sizes")).toBe("both about pot sizes");
    // Only the name of one of them, or a whole story. So a word that they share has to do.
    expect(read("“Buy pots”")).toBe("both about pots");
    expect(read("the tomatoes that you grow in the big pots that you buy in the shop")).toBe(
      "both about pots",
    );
    expect(readReason("", tomatoes, { title: "Call Ben", notes: [] })).toBe("");
    const spanish = { title: "Learn Spanish", notes: [] };
    expect(readReason("Spanish at the library", spanish, pots)).toBe(
      "both about Spanish at the library",
    );
    const podcast = { ...tomatoes, about: "Podcast" };
    expect(
      readReason("Buy blankets", { title: "Buy blankets", notes: [], about: "Podcast" }, podcast),
    ).toBe("both about Podcast");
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

test("next to an idea that fits a question well, others that hardly do are left out", () => {
  const question = Float32Array.of(1, 0);
  const at = (id: string, like: number) => ({ id, vector: Float32Array.of(like, 0) });
  expect(answersTo(question, [at("poor", 0.3), at("good", 0.6), at("fair", 0.4)], 5)).toEqual([
    "good",
    "fair",
  ]);
  expect(answersTo(question, [at("poor", 0.3), at("no", 0.2)], 5)).toEqual(["poor"]);
  expect(answersTo(question, [], 5)).toEqual([]);
});

test("an answer gets the ideas that the model finds fitting, and not only the likest", () => {
  const rated = [
    { id: "alike, but no", likeness: 0.5, likely: 0.01 },
    { id: "less alike, but yes", likeness: 0.3, likely: 0.95 },
    { id: "both", likeness: 0.45, likely: 0.9 },
    { id: "neither", likeness: 0.2, likely: 0.1 },
  ];
  const ids = (some: typeof rated) => chooseAnswers(some).map(({ id }) => id);
  expect(ids(rated)).toEqual(["both", "less alike, but yes"]);
  expect(ids(rated.slice(3))).toEqual([]);
  expect(ids([])).toEqual([]);
});

test("what is on more than one list comes first", () => {
  expect(merge([["a", "b", "c"], ["c", "d"], []], 3)).toEqual(["c", "a", "b"]);
});
