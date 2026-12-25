import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { likeness, meaningOf } from "../../src/main/graph/find";
import type { PromptMessage } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { type LabIdea, SPACES, TWICE } from "./ideas";

/**
 * Measures ways to decide which ideas belong together. Writes every number to
 * LAB_RESULT, so that limits can be tried out later without the models. With
 * LAB_SPACE, only one of the spaces is measured.
 */
const path = process.env.LAB_RESULT ?? resolve("lab-links.json");
const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);

beforeAll(async () => {
  const setup = {
    python: process.env.BRAIN_PYTHON ?? resolve("python/.venv/bin/python"),
    scripts: resolve("python"),
  };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});

const show = ({ title, notes }: LabIdea) => [title, ...notes.slice(0, 4)].join(" · ");
const both = (a: LabIdea, b: LabIdea) => `Idea A: ${show(a)}\nIdea B: ${show(b)}`;

const GRADES = `Answer with one digit:
3 = one is a part, a cause, a solution, a next step, or a cost of the other
2 = whoever works on one would want to look at the other
1 = only the same broad area, or they share a word
0 = nothing to do with each other
Most pairs are 0 or 1.`;

/** Each is answered with one token, whose likelihood is the score. */
const JUDGES: Record<string, string> = {
  grade: `You get two ideas from one person's notes. Decide how closely they belong together. ${GRADES}`,
  gradeExamples: `You get two ideas from one person's notes. Decide how closely they belong together. ${GRADES}

Examples:
Idea A: Grow tomatoes on the balcony · Six hours of sun
Idea B: Buy pots of 20 liters · Clay ones dry out
Answer: 3
Idea A: Grow tomatoes on the balcony · Six hours of sun
Idea B: Learn to make pasta sauce
Answer: 2
Idea A: Grow tomatoes on the balcony · Six hours of sun
Idea B: Paint the balcony door
Answer: 1
Idea A: Grow tomatoes on the balcony · Six hours of sun
Idea B: Call the dentist
Answer: 0`,
  remind: `You get two ideas from one person's notes. While they work on idea A, would it really help them to be reminded of idea B? Sharing a word or a place is not enough. Answer only yes or no. For most pairs, the answer is no.`,
  same: `You get two ideas from one person's notes. Are they one and the same idea, written down twice, so that they should be put together? Two steps, two parts, or two examples of one plan are different ideas. Answer only yes or no.`,
};

const REASONS: Record<string, string> = {
  short: `You get two ideas from one person's notes that belong together. Say how, in 2 to 7 words, with words from the ideas. Do not repeat a name of an idea, and do not make anything up. Answer with those words only.

Examples:
Idea A: Grow tomatoes on the balcony · Six hours of sun
Idea B: Learn to make pasta sauce
Answer: the tomatoes could go into it
Idea A: Buy pots of 20 liters
Idea B: Grow tomatoes on the balcony · They need room for roots
Answer: the tomatoes need big pots`,
  shared: `You get two ideas from one person's notes that belong together. Name the one thing that connects them, in 1 to 4 words taken from the ideas. Answer with those words only.`,
};

interface Token {
  token: string;
  logprob: number;
}

async function ask(messages: PromptMessage[], options: object): Promise<Response> {
  const { port, token } = await chat.server(AbortSignal.timeout(60_000));
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messages,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0,
      ...options,
    }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response;
}

/** How likely the model is to answer with each of the first tokens. */
async function weigh(system: string, user: string): Promise<Record<string, number>> {
  const response = await ask(
    [
      { role: "system", content: system },
      { role: "user", content: `${user}\nAnswer:` },
    ],
    { max_tokens: 1, logprobs: true, top_logprobs: 10 },
  );
  const { choices } = (await response.json()) as {
    choices: { logprobs: { content: { top_logprobs: Token[] }[] } }[];
  };
  const found: Record<string, number> = {};
  for (const { token, logprob } of choices[0]!.logprobs.content[0]!.top_logprobs) {
    const word = token.trim().toLowerCase();
    found[word] = Math.round(((found[word] ?? 0) + Math.exp(logprob)) * 1e4) / 1e4;
  }
  return found;
}

async function say(system: string, user: string): Promise<string> {
  const response = await ask(
    [
      { role: "system", content: system },
      { role: "user", content: `${user}\nAnswer:` },
    ],
    { max_tokens: 24 },
  );
  const { choices } = (await response.json()) as { choices: { message: { content: string } }[] };
  return choices[0]!.message.content.trim();
}

test("weigh every pair", { timeout: 60 * 60_000 }, async () => {
  const pairs: object[] = [];
  let calls = 0;
  let spent = 0;
  const timed = async <T>(work: Promise<T>): Promise<T> => {
    const started = Date.now();
    const result = await work;
    calls++;
    spent += Date.now() - started;
    return result;
  };
  for (const [space, { ideas, strong, fine, same }] of Object.entries(SPACES)) {
    if (process.env.LAB_SPACE && process.env.LAB_SPACE !== space) continue;
    const vectors = await meaning.read(ideas.map(meaningOf), "idea");
    const is = (list: string, pair: string) => list.split(" ").includes(pair);
    for (const [index, b] of ideas.entries()) {
      for (const [earlier, a] of ideas.slice(0, index).entries()) {
        const pair = `${a.id}-${b.id}`;
        const label = is(strong, pair) ? "strong" : is(fine, pair) ? "fine" : "no";
        // The new idea comes first, so that what was read of it is used again.
        const words = both(b, a);
        const judged: Record<string, unknown> = {};
        for (const [name, system] of Object.entries(JUDGES)) {
          if (name === "same" && label !== "strong") continue;
          judged[name] = await timed(weigh(system, words));
        }
        const reasons: Record<string, string> = {};
        if (label !== "no") {
          for (const [name, system] of Object.entries(REASONS)) {
            reasons[name] = await say(system, words);
          }
        }
        const cosine = Math.round(likeness(vectors[index]!, vectors[earlier]!) * 1e4) / 1e4;
        const titles = [a.title, b.title];
        pairs.push({
          space,
          pair,
          label,
          same: is(same, pair),
          titles,
          cosine,
          ...judged,
          reasons,
        });
      }
    }
  }
  const twice: object[] = [];
  for (const [a, b, same] of TWICE) {
    const [one, other] = await meaning.read([a, b].map(meaningOf), "idea");
    const cosine = Math.round(likeness(one!, other!) * 1e4) / 1e4;
    const judged = await weigh(JUDGES.same!, both(b, a));
    twice.push({ titles: [a.title, b.title], same, cosine, judged });
  }
  const average = Math.round(spent / calls);
  writeFileSync(
    path,
    [
      `{"millisecondsPerCall": ${average},`,
      `"pairs": [\n${pairs.map((pair) => JSON.stringify(pair)).join(",\n")}\n],`,
      `"twice": [\n${twice.map((pair) => JSON.stringify(pair)).join(",\n")}\n]}\n`,
    ].join("\n"),
  );
  console.log(`${pairs.length} pairs, ${average} ms for each call. ${path}`);
});
