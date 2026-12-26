import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { CANDIDATES, MAX_IDEA_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { findAbouts } from "../../src/main/graph/about";
import { meaningOf, nearest } from "../../src/main/graph/find";
import { rate } from "../../src/main/graph/link";
import { shorten } from "../../src/main/graph/topics";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { TOPICS } from "../app/sample";
import { SPACES } from "./ideas";
import { SMALL_DUMPS } from "./small-dumps";
import { DUMPS_BY_SUBJECT } from "./subjects";

/** What pulls ideas into topics, to try other strengths on it without the models. */
const path = process.env.LAB_RESULT ?? resolve("lab-pulls.jsonl");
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

interface Told {
  subject: string | null;
  title: string;
  notes: string[];
  about?: string | null;
}

async function withAbouts(dump: Told[]): Promise<Told[]> {
  const text = dump.map(({ title, notes }) => [title, ...notes].join(". ")).join(". ");
  const passages = [{ start: 0, end: text.length }];
  const server = await chat.server(signal);
  const abouts = await findAbouts(
    text,
    dump.map(({ title }) => ({ title, passages })),
    async (prompt, schema) => {
      const options = { sampling: REASON_SAMPLING, maxTokens: MAX_IDEA_TOKENS, signal, schema };
      return (await write(server, prompt, options)).text;
    },
  );
  return dump.map((idea, index) => ({ ...idea, about: abouts[index] }));
}

const CASES: Record<string, Told[][]> = {
  sample: Object.entries(TOPICS).map(([subject, ideas]) =>
    ideas.map(([, title, notes]) => ({ subject, title, notes })),
  ),
  subjects: DUMPS_BY_SUBJECT.map((dump) =>
    dump.map(([subject, title, ...notes]) => ({ subject, title, notes })),
  ),
  small: SMALL_DUMPS.map((dump) =>
    dump.map(([subject, title]) => ({ subject, title: title.replace(/\.$/, ""), notes: [] })),
  ),
  lab: Object.entries(SPACES).map(([subject, { ideas }]) =>
    ideas.map(({ title, notes, about = null }) => ({ subject, title, notes, about })),
  ),
};

test.each(Object.entries(CASES))("%s", { timeout: 30 * 60_000 }, async (name, dumps) => {
  const ideas: Told[] = [];
  for (const dump of dumps) ideas.push(...(name === "lab" ? dump : await withAbouts(dump)));
  const vectors = await meaning.read(ideas.map(meaningOf), "idea");
  const topics = await meaning.read(ideas.map(meaningOf), "topic");
  const server = await chat.server(signal);
  const ask = (prompt: PromptMessage[]) => weigh(server, prompt, signal);
  for (const [index, idea] of ideas.entries()) {
    const before = vectors.slice(0, index).map((vector, at) => ({ id: String(at), vector }));
    const rated = await Promise.all(
      [0, 1, 2].map(async (lane) => {
        const mine = nearest(vectors[index]!, before, CANDIDATES).filter(
          (_, at) => at % 3 === lane,
        );
        const all = [];
        for (const { id, score } of mine) {
          all.push({ to: Number(id), ...(await rate(idea, ideas[Number(id)]!, score, ask)) });
        }
        return all;
      }),
    );
    const topic = [...shorten(topics[index]!)].map((number) => Math.round(number * 1e4));
    appendFileSync(
      path,
      `${JSON.stringify({ name, index, ...idea, topic, rated: rated.flat() })}\n`,
    );
  }
});
