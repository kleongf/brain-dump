import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { GRAPH_SAMPLING, REASON_SAMPLING } from "../../src/main/config";
import { findAbouts } from "../../src/main/graph/about";
import { likeness, meaningOf, type Seen } from "../../src/main/graph/find";
import { findIdeas } from "../../src/main/graph/ideas";
import { gradeOf, gradePrompt, yesOf } from "../../src/main/graph/link";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { BELONG_TOO, DO_NOT_EITHER } from "./apart";

/** Other questions about the pairs of lab-pairs.jsonl, and the second half of apart.ts. */
const before = process.env.LAB_PAIRS ?? resolve("lab-pairs.jsonl");
const path = process.env.LAB_RESULT ?? resolve("lab-asked.jsonl");
const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;

beforeAll(async () => {
  writeFileSync(path, "");
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

const ask = async (messages: PromptMessage[]) => weigh(await chat.server(signal), messages, signal);
const say = async (
  prompt: PromptMessage[],
  schema: object,
  sampling: typeof GRAPH_SAMPLING | typeof REASON_SAMPLING = GRAPH_SAMPLING,
) => {
  const options = { sampling, maxTokens: 1600, signal, schema };
  return (await write(await chat.server(signal), prompt, options)).text;
};

interface Known extends Seen {
  id: string;
  subject: string | null;
  withIt: Float32Array;
  without: Float32Array;
}

async function ideasIn(
  text: string,
  name: string,
  subjects?: (at: number, to: number) => string | null,
) {
  const found = await findIdeas(
    text,
    new Date("2026-12-26T12:00:00"),
    { write: say, howLikely: async (prompt) => yesOf(await ask(prompt)) },
    quiet,
  );
  const abouts = await findAbouts(text, found, (prompt, schema) =>
    say(prompt, schema, REASON_SAMPLING),
  );
  return read(
    found.map(({ title, notes, passages }, index) => {
      const all = passages.map(({ start, end }) => subjects?.(start, end) ?? null);
      return {
        id: `${name}-${index}`,
        title,
        notes,
        about: abouts[index],
        subject: new Set(all).size === 1 ? all[0]! : null,
      };
    }),
  );
}

async function read(ideas: (Seen & { id: string; subject: string | null })[]): Promise<Known[]> {
  const withIt = await meaning.read(ideas.map(meaningOf), "idea");
  const without = await meaning.read(
    ideas.map((idea) => meaningOf({ ...idea, about: null })),
    "idea",
  );
  return ideas.map((idea, at) => ({ ...idea, withIt: withIt[at]!, without: without[at]! }));
}

/** The prompt says one more thing if there are brackets. Without them it was shorter. */
const BRACKETS = /(Most pairs are 0 or 1\.) In brackets.*$/s;
function plain(idea: Seen, other: Seen): PromptMessage[] {
  const [system, user] = gradePrompt({ ...idea, about: null }, { ...other, about: null });
  return [{ ...system!, content: system!.content.replace(BRACKETS, "$1") }, user!];
}
function softer(idea: Seen, other: Seen): PromptMessage[] {
  const [system, user] = gradePrompt(idea, other);
  const content = system!.content.replace(
    BRACKETS,
    "$1 In brackets is what they were talking about. It tells you what the words mean. Two ideas from different talks can still belong together, if one helps with the other.",
  );
  return [{ ...system!, content }, user!];
}

async function weighAll(idea: Known, other: Known, extra: object): Promise<void> {
  const [now, plainly, soft] = await Promise.all([
    ask(gradePrompt(idea, other)),
    ask(plain(idea, other)),
    ask(softer(idea, other)),
  ]);
  const show = ({ id, title, notes, about, subject }: Known) => ({
    id,
    title,
    notes,
    about,
    subject,
  });
  const line = {
    set: "apart2",
    ...extra,
    idea: show(idea),
    other: show(other),
    likeness: likeness(idea.withIt, other.withIt),
    likenessPlain: likeness(idea.without, other.without),
    now,
    before: plainly,
    soft,
    asked: await askAll(idea, other),
  };
  appendFileSync(path, `${JSON.stringify(line)}\n`);
}

const AGAIN = `A person writes down thoughts on different days. You get two of them. When they look at one, should the app show them the other, because it helps with it, explains it, or could be used for it? The same word, day, place, or broad area is not enough. Answer only yes or no.`;

const WITH_EXAMPLES = `People write down thoughts on different days and forget them. You get two from one person. Decide if the app should say "by the way, you once wrote this", because one could help with the other, explain it, or get in its way. Look at what they mean, and not at the words that they share. The same word, day, place, or broad area is not enough. Answer only yes or no.

Examples:
Idea A: The printer is too loud for the bedroom
Idea B: Clear out the closet under the stairs
Answer: yes

Idea A: The credit card runs out in May
Idea B: Get a birthday card for Ana
Answer: no

Idea A: Bake a cake for the family lunch
Idea B: My sister is allergic to nuts
Answer: yes

Idea A: Paint the front door red
Idea B: Clean the windows before the guests come
Answer: no

Idea A: The elevator is broken again
Idea B: Grandpa visits next week · Stairs are hard for him
Answer: yes

Idea A: Take the trash out tonight
Idea B: The concert is tonight
Answer: no`;

const KINDS = `You get two ideas from one person's notes, from different days. What has one to do with the other? Answer with one digit:
0 = nothing, or they only share a word, a day, a place, or a broad area
1 = one could be used for the other, or solves its problem
2 = one is the reason for the other, or gets in its way
3 = both are steps or parts of the same plan`;

const GRADE_EXAMPLES = `You get two ideas from one person's notes. Decide how closely they belong together. Answer with one digit:
3 = one is a part, a cause, a solution, a next step, or a cost of the other
2 = whoever works on one would want to look at the other
1 = only the same broad area, or they share a word
0 = nothing to do with each other
Most pairs are 0 or 1.

Examples:
Idea A: The printer is too loud for the bedroom
Idea B: Clear out the closet under the stairs
Answer: 3

Idea A: The credit card runs out in May
Idea B: Get a birthday card for Ana
Answer: 0

Idea A: The elevator is broken again
Idea B: Grandpa visits next week · Stairs are hard for him
Answer: 3

Idea A: Paint the front door red
Idea B: Clean the windows before the guests come
Answer: 1`;

const TELL = `You get two thoughts that one person wrote down on different days. Say in one short sentence how one could help with the other, explain it, or get in its way. If there is nothing, say "Nothing".`;
const REALLY = `Is that a real connection, which this person would be glad to be reminded of? The same word, day, place, or broad area is not enough. Answer only yes or no.`;

type Shown = Pick<Seen, "title" | "notes" | "about">;
async function askAll(idea: Shown, other: Shown): Promise<object> {
  const bare = (one: Shown) => ({ ...one, about: null });
  const as = (content: string, a: Shown, b: Shown) => [
    { role: "system" as const, content },
    gradePrompt(a, b)[1]!,
  ];
  const [a, b] = [bare(idea), bare(other)];
  // Three at once, as in the app. More of them take too much memory.
  const [again, againAbout, kinds] = await Promise.all([
    ask(as(AGAIN, a, b)),
    ask(as(AGAIN, idea, other)),
    ask(as(KINDS, a, b)),
  ]);
  const [examples, examplesTurned, examplesAbout] = await Promise.all([
    ask(as(WITH_EXAMPLES, a, b)),
    ask(as(WITH_EXAMPLES, b, a)),
    ask(as(WITH_EXAMPLES, idea, other)),
  ]);
  const [graded, gradedTurned] = await Promise.all([
    ask(as(GRADE_EXAMPLES, a, b)),
    ask(as(GRADE_EXAMPLES, b, a)),
  ]);
  const options = { sampling: REASON_SAMPLING, maxTokens: 48, signal };
  const { text } = await write(await chat.server(signal), as(TELL, a, b), options);
  const told = await ask([
    ...as(TELL, a, b),
    { role: "assistant", content: text },
    { role: "user", content: REALLY },
  ]);
  return {
    again,
    againAbout,
    examples,
    examplesTurned,
    examplesAbout,
    kinds,
    graded,
    gradedTurned,
    text,
    told,
  };
}

const minutes = (count: number) => ({ timeout: count * 60_000 });

test("more things said on different days", minutes(30), async () => {
  for (const [label, pairs] of Object.entries({ yes: BELONG_TOO, no: DO_NOT_EITHER })) {
    for (const [index, [first, later]] of pairs.entries()) {
      const others = await ideasIn(first, `${label}${index}a`);
      for (const idea of await ideasIn(later, `${label}${index}b`)) {
        for (const other of others) await weighAll(idea, other, { label, pair: index });
      }
    }
  }
});

interface Line {
  set: string;
  run?: number;
  label?: string;
  idea: Shown & { id: string; subject: string | null };
  other: Shown & { id: string; subject: string | null };
  soft: Record<string, number>;
  before: Record<string, number>;
}

/** The others get a low grade whichever way they are asked about. */
function isWorthAsking({ set, run, idea, other, soft, before }: Line): boolean {
  if (set === "tomato") return run === 0 || run === 2;
  if (set === "apart") return true;
  if (set === "judged") return gradeOf(soft) >= 1.5;
  if (!idea.subject || !other.subject || idea.subject === other.subject) return false;
  return Math.max(gradeOf(soft), gradeOf(before)) >= 1.9;
}

test("pairs from before", minutes(60), async () => {
  const lines = readFileSync(before, "utf8").split("\n").filter(Boolean);
  for (const line of lines.map((one) => JSON.parse(one) as Line)) {
    if (!isWorthAsking(line)) continue;
    const { set, run, idea, other } = line;
    const asked = await askAll(idea, other);
    const result = { set, run, idea: idea.id, other: other.id, asked };
    appendFileSync(path, `${JSON.stringify(result)}\n`);
  }
});
