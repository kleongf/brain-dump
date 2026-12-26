import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { GRAPH_SAMPLING, REASON_SAMPLING } from "../../src/main/config";
import { findAbouts } from "../../src/main/graph/about";
import { likeness, meaningOf, type Seen } from "../../src/main/graph/find";
import { findIdeas } from "../../src/main/graph/ideas";
import { gradePrompt, yesOf } from "../../src/main/graph/link";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { BELONG, DO_NOT } from "./apart";
import { SPACES } from "./ideas";
import { SMALL_DUMPS } from "./small-dumps";

/** Raw numbers for pairs of ideas, with and without what they are about. */
const path = process.env.LAB_RESULT ?? resolve("lab-pairs.jsonl");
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

async function weighAll(set: string, idea: Known, other: Known, extra: object): Promise<void> {
  const [now, before, soft] = await Promise.all([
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
    set,
    ...extra,
    idea: show(idea),
    other: show(other),
    likeness: likeness(idea.withIt, other.withIt),
    likenessPlain: likeness(idea.without, other.without),
    now,
    before,
    soft,
  };
  appendFileSync(path, `${JSON.stringify(line)}\n`);
}

const minutes = (count: number) => ({ timeout: count * 60_000 });

test("the test that fails, ten times", minutes(10), async () => {
  for (let run = 0; run < 10; run++) {
    const first = await ideasIn(
      "The balcony gets six hours of sun, so I could grow tomatoes there. I have to call the dentist on Monday.",
      `tomato${run}a`,
    );
    const later = await ideasIn(
      "Homemade tomato sauce would be nice for winter, in big jars.",
      `tomato${run}b`,
    );
    for (const idea of later) {
      for (const other of first) await weighAll("tomato", idea, other, { run });
    }
  }
});

test("things said on different days", minutes(30), async () => {
  for (const [label, pairs] of Object.entries({ yes: BELONG, no: DO_NOT })) {
    for (const [index, [first, later]] of pairs.entries()) {
      const others = await ideasIn(first, `${label}${index}a`);
      for (const idea of await ideasIn(later, `${label}${index}b`)) {
        for (const other of others) await weighAll("apart", idea, other, { label, pair: index });
      }
    }
  }
});

/** What the app would let the model compare, whichever way it looks for it. */
function near(idea: Known, among: Known[]): Known[] {
  const best = (score: (other: Known) => number) =>
    among
      .filter((other) => score(other) >= 0.25)
      .toSorted((one, other) => score(other) - score(one))
      .slice(0, 8);
  return [
    ...new Set([
      ...best((other) => likeness(idea.withIt, other.withIt)),
      ...best((other) => likeness(idea.without, other.without)),
    ]),
  ];
}

test("pairs that a person judged", minutes(30), async () => {
  for (const [space, { ideas, strong, fine }] of Object.entries(SPACES)) {
    const known = await read(ideas.map((idea) => ({ ...idea, subject: null })));
    for (const [index, idea] of known.entries()) {
      for (const other of near(idea, known.slice(0, index))) {
        const is = (list: string) => list.split(" ").includes(`${other.id}-${idea.id}`);
        const label = is(strong) ? "strong" : is(fine) ? "fine" : "no";
        await weighAll("judged", idea, other, { space, label });
      }
    }
  }
});

test("short dumps in one graph", minutes(60), async () => {
  const known: Known[] = [];
  for (const [index, dump] of SMALL_DUMPS.entries()) {
    const text = dump.map(([, sentence]) => sentence).join(" ");
    const subjectAt = (start: number, end: number) => {
      let from = 0;
      const here = dump.flatMap(([subject, sentence]) => {
        const at = from;
        from += sentence.length + 1;
        return subject && at < end && at + sentence.length > start ? [subject] : [];
      });
      return new Set(here).size === 1 ? here[0]! : null;
    };
    for (const idea of await ideasIn(text, `small${index}`, subjectAt)) {
      for (const other of near(idea, known)) await weighAll("small", idea, other, { dump: index });
      known.push(idea);
    }
  }
});
