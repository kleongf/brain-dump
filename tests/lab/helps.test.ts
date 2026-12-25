import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { nearest, meaningOf } from "../../src/main/graph/find";
import { yesOf } from "../../src/main/graph/link";
import { weigh } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { SPACES } from "./ideas";
import { ASKED } from "./questions";
import { Recording } from "./recording";

/**
 * Can the chat model tell which of the ideas that search found belong in an
 * answer? Keeps how sure it is about each in LAB_ANSWERS, to choose from.
 */
const WAYS = {
  see: `A person looks for something among their own notes. You get what they typed, and one of their ideas. Does this idea have to do with what they look for, so that they would want to see it? Answer only yes or no.`,
  answer: `You get a question, or a few words, that a person typed to find something in their own notes, and one idea from these notes. Would this idea be part of a good answer? If it is about something else, and you would have to stretch to connect the two, the answer is no. Answer only yes or no.`,
};

const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
const signal = new AbortController().signal;

beforeAll(async () => {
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

test("which ideas help with a question", { timeout: 60 * 60_000 }, async () => {
  const answers = new Recording(process.env.LAB_ANSWERS ?? resolve("lab-helps.jsonl"), false);
  for (const [space, questions] of Object.entries(ASKED)) {
    const { ideas } = SPACES[space]!;
    const vectors = await meaning.read(ideas.map(meaningOf), "idea");
    const among = ideas.map(({ id }, index) => ({ id, vector: vectors[index]! }));
    for (const [question, wanted] of questions) {
      const [vector] = await meaning.read([question], "question");
      const rated: object[] = [];
      const started = Date.now();
      for (const { id, score } of nearest(vector!, among, 10, 0.15)) {
        const { title, notes } = ideas.find((one) => one.id === id)!;
        const likely: Record<string, number> = {};
        for (const [way, system] of Object.entries(WAYS)) {
          const content = `They look for: ${question}\nThe idea: ${[title, ...notes].join(" · ")}\nAnswer:`;
          const messages = [
            { role: "system" as const, content: system },
            { role: "user" as const, content },
          ];
          likely[way] = yesOf(await weigh(await chat.server(signal), messages, signal));
        }
        rated.push({ id: Number(id), score, ...likely });
      }
      const seconds = (Date.now() - started) / 1000;
      await answers.get({ space, question }, () =>
        Promise.resolve({ space, question, wanted, rated, seconds }),
      );
    }
  }
});
