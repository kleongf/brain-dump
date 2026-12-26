import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { leansPrompt, readTalk, tell } from "../../src/main/graph/follow";
import { yesOf } from "../../src/main/graph/link";
import { harmless, type PromptMessage, weigh } from "../../src/main/llm";
import { ChatModel } from "../../src/main/models";
import { namedIn, renumber } from "../../src/shared/mentions";
import { SPACES } from "./ideas";
import { FIRST } from "./talks";

const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const signal = new AbortController().signal;
beforeAll(async () => {
  chat.start({ python: process.env.BRAIN_PYTHON!, scripts: resolve("python") });
  await chat.ready();
}, 300_000);
afterAll(() => chat.stop());

const ALONE = `A person types something into a search field for their own notes. You see only that, and nothing of what came before. Does it say what it is about, so that a search can find the right notes? Answer only yes or no.

Yes: "What do I know about roses?", "birthday", "where do I get apple trees?", "who can help me in the garden"
No: "how deep should it be?", "why is that hard?", "what else?", "the second one", "in one sentence", "and in winter?", "when did she say so?"`;
const BACK = `You get a question about a person's notes with its answer, and what the person types next. Which words in what they type stand for something in the answer, such as "it", "that", "those", "she", "there", "the first", or "else"? If any do, or if something is left out that only the answer tells, answer yes. If what they type names everything itself, answer no. Answer only yes or no.`;

const one = (system: string, content: string): PromptMessage[] => [
  { role: "system", content: system },
  { role: "user", content: harmless(content) },
];

test("which prompt tells them apart", { timeout: 900_000 }, async () => {
  const server = await chat.server(signal);
  const rows: { leans: boolean; now: string; scores: number[] }[] = [];
  for (const { space, said, then } of FIRST) {
    const { ideas } = SPACES[space]!;
    const talk = readTalk(
      said.map(([question, answer]) => {
        const numbers = namedIn(answer, ideas.length).sort((a, b) => a - b);
        const found = numbers.map((n) => ideas.find(({ id }) => id === String(n))!);
        return { question, answer: renumber(answer, (n) => numbers.indexOf(n) + 1), found };
      }),
    );
    const last = { ...talk, turns: talk.turns.slice(-1) };
    for (const { now, leans } of then) {
      const ask = async (prompt: PromptMessage[]) => yesOf(await weigh(server, prompt, signal));
      const scores = [
        await ask(leansPrompt(talk, now)),
        await ask(leansPrompt(last, now)),
        1 - (await ask(one(ALONE, `They type: ${now}\nAnswer:`))),
        await ask(one(BACK, `${tell(last.turns, talk.ideas)}\n\nThey type next: ${now}\nAnswer:`)),
      ];
      rows.push({ leans, now, scores });
    }
  }
  const lines = ["prompt+examples | only last turn | alone, no context | points back"];
  for (const { leans, now, scores } of rows.sort((a, b) => Number(b.leans) - Number(a.leans)))
    lines.push(`${leans ? "LEANS" : "alone"} ${scores.map((s) => s.toFixed(2)).join(" ")} ${now}`);
  appendFileSync("/tmp/leans.md", `${lines.join("\n")}\n`);
});
