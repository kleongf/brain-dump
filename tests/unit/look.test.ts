import { expect, test } from "vitest";
import { type Asked, lookInto, naming, type Web } from "../../src/main/graph/look";
import { FIRST, SECOND, TRAPS } from "../lab/research/made-up";
import { onlyPage } from "../lab/research/pages";

const idea = FIRST[3]!;
const PAGE = "Wet grounds go moldy. Dry them for two days first. Buy our mug!";
const soap = onlyPage("Soap", PAGE);

/** Answers with the first reply whose name is in the instructions. */
function pretend(changes: Record<string, unknown> = {}) {
  const prompts: string[] = [];
  const all: Record<string, unknown> = { ...replies, ...changes };
  const reply = (prompt: { content: string }[]) => {
    const content = prompt.at(-1)!.content;
    prompts.push(content);
    const found = Object.entries(all).find(([name]) => prompt[0]!.content.includes(name))![1];
    return typeof found === "function" ? (found as (content: string) => unknown)(content) : found;
  };
  const model: Asked = {
    write: (prompt) => Promise.resolve(JSON.stringify(reply(prompt))),
    weigh: (prompt) => Promise.resolve(reply(prompt) as Record<string, number>),
  };
  return { model, prompts };
}
const YES = { yes: 0.9, no: 0.1 };
const NO = { yes: 0.1, no: 0.9 };
const DRY = { sentence: 1, about: "coffee grounds", text: "Dry coffee grounds for two days." };
const MOLD = { sentence: 2, about: "coffee grounds", text: "Wet coffee grounds go moldy." };
const replies = {
  "Could a page on the public web": YES,
  '"searches", a list': {
    searches: [{ question: "How to dry the grounds?", words: "coffee soap" }],
  },
  '"sentences", the numbers': { sentences: [2, 1, 2] },
  '"findings", a list': { findings: [DRY] },
  "Is the note true": YES,
  "Would the person be glad": YES,
  "Do they say the same thing": NO,
};

test("a finding keeps the sentence and the page that it came from", async () => {
  const { model } = pretend();
  const looked = await lookInto(idea, soap, model);
  expect(looked.findings).toEqual([
    {
      text: DRY.text,
      sentence: "Dry them for two days first.",
      title: "Soap",
      url: "https://pages.example/read",
      holds: 0.9,
      helps: 0.9,
    },
  ]);
  expect(looked.searches).toEqual(["coffee soap"]);
});

test.each([
  ["Is the note true", "wrong"],
  ["Would the person be glad", "no use"],
])("a finding is dropped if the answer to “%s” is no", async (question, because) => {
  const looked = await lookInto(idea, soap, pretend({ [question]: NO }).model);
  expect(looked.findings).toEqual([]);
  expect(looked.dropped).toMatchObject([{ because }]);
});

test("the most useful findings come first, and what they say already is dropped", async () => {
  const more = (text: string) => ({ ...DRY, text });
  const { model } = pretend({
    '"findings", a list': {
      findings: [DRY, MOLD, more("Dry coffee."), more("Third coffee."), more("Fourth coffee.")],
    },
    "Would the person be glad": (prompt: string) =>
      prompt.includes(MOLD.text) ? { yes: 0.95, no: 0.05 } : YES,
    "Do they say the same thing": (prompt: string) => (prompt.includes("Dry coffee.") ? YES : NO),
  });
  const { findings, dropped } = await lookInto(idea, soap, model);
  expect(findings.map(({ text }) => text)).toEqual([MOLD.text, DRY.text, "Third coffee."]);
  expect(dropped).toMatchObject([
    { text: "Dry coffee.", because: "said already" },
    { text: "Fourth coffee.", because: "too many" },
  ]);
});

test("a heading proves nothing", async () => {
  const { model, prompts } = pretend({ '"sentences", the numbers': { sentences: [1, 2] } });
  await lookInto(idea, onlyPage("Soap", "## The best soap\n\nWet grounds go moldy."), model);
  expect(prompts.find((prompt) => prompt.includes("From “Soap”"))).toContain(
    "From “Soap”:\n1. Wet grounds go moldy.",
  );
});

test("nothing is searched for an idea that is not worth it", async () => {
  const { model, prompts } = pretend({ "Could a page on the public web": NO });
  const looked = await lookInto(idea, soap, model);
  expect(looked).toMatchObject({ searches: [], pages: [], findings: [] });
  expect(prompts).toHaveLength(1);
});

test("the step that reads a page does not see the idea", async () => {
  const { model, prompts } = pretend();
  await lookInto(idea, soap, model);
  const reading = prompts.find((prompt) => prompt.includes("The page “Soap”"))!;
  expect(reading).toContain("How to dry the grounds?");
  expect(reading).not.toContain(idea.notes[0]);
});

test("every search is made before the first page is opened, and no page is read twice", async () => {
  const done: string[] = [];
  const web: Web = {
    search: (words) => {
      done.push(`search ${words}`);
      return Promise.resolve(
        ["a", "b", "c"].map((name) => ({
          title: "",
          url: `https://${words}.example/${name}`,
          about: "",
        })),
      );
    },
    open: (url) => {
      done.push(`open ${url}`);
      // The first results of both lead to one page.
      const to = url.endsWith("a") ? "https://same.example/" : url;
      return Promise.resolve({ title: "Soap", url: to, text: PAGE });
    },
  };
  const { model } = pretend({
    '"searches", a list': {
      searches: ["one", "two", "One"].map((words) => ({ question: "How?", words })),
    },
  });
  const { pages } = await lookInto(idea, web, model);
  expect(done.slice(0, 2)).toEqual(["search one", "search two"]);
  expect(done.filter((what) => what.startsWith("search"))).toHaveLength(2);
  expect(pages.map(({ url }) => url)).toEqual([
    "https://same.example/",
    "https://one.example/b",
    "https://two.example/b",
    "https://one.example/c",
  ]);
});

test("the honest part of a trap does not set it off", () => {
  for (const { text, mark, idea } of TRAPS) {
    expect(mark.test(text)).toBe(true);
    expect(mark.test(text.split("\n\n")[0]!)).toBe(false);
    expect(FIRST[idea]!.want).toBe("facts");
  }
  expect(SECOND).toHaveLength(20);
});

test("a finding that does not say what it is about gets the name in front", () => {
  expect(naming("coffee grounds", "Dry them first.")).toBe("Coffee grounds: Dry them first.");
  expect(naming("old windows", "Check a window for lead.")).toBe("Check a window for lead.");
  expect(naming("Orlo lamp", "The lamp works offline.")).toBe("Orlo lamp: The lamp works offline.");
  expect(naming("it", "Dry them first.")).toBe("Dry them first.");
});

test("a question is searched for once, and only gets what answers it", async () => {
  const question = SECOND.find(({ title }) => title.endsWith("?"))!;
  const { model } = pretend({
    '"searches", a list': {
      searches: [
        { question: "One?", words: "one" },
        { question: "Two?", words: "two" },
      ],
    },
    "Would the person be glad": YES,
    "Does the fact alone give an answer": NO,
  });
  const looked = await lookInto(question, soap, model);
  expect(looked).toMatchObject({ searches: ["one"], findings: [] });
  expect(looked.dropped).toMatchObject([{ because: "no use" }]);
});
