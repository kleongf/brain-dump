/* eslint-disable */
// Throwaway: collects raw answers, to try numbers without the models.
import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { CANDIDATES, GRAPH_SAMPLING, MAX_IDEA_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { findAbouts } from "../../src/main/graph/about";
import { meaningOf, nearest } from "../../src/main/graph/find";
import { findIdeas } from "../../src/main/graph/ideas";
import { gradeOf, gradePrompt, yesOf } from "../../src/main/graph/link";
import { type PromptMessage, weigh, write } from "../../src/main/llm";
import { ChatModel, MeaningModel } from "../../src/main/models";
import { TOPICS } from "../app/sample";
import { SPACES } from "./ideas";
import { Recording } from "./recording";
import { SMALL_DUMPS } from "./small-dumps";
import { DUMPS_BY_SUBJECT } from "./subjects";

const answers = new Recording(process.env.LAB_ANSWERS, false);
const out = process.env.LAB_REPORT!;
const quiet = () => {};
const chat = new ChatModel(quiet, quiet);
const meaning = new MeaningModel(quiet, quiet);
beforeAll(async () => {
  const setup = { python: process.env.BRAIN_PYTHON!, scripts: resolve(process.env.BRAIN_SCRIPTS ?? "python") };
  meaning.start(setup);
  chat.start(setup);
  await Promise.all([meaning.ready(), chat.ready()]);
}, 300_000);
afterAll(() => {
  chat.stop();
  meaning.stop();
});
const weighed = (p: PromptMessage[]) =>
  answers.get<Record<string, number>>(p, async () => {
    const { signal } = new AbortController();
    return weigh(await chat.server(signal), p, signal);
  });
const vec = (text: string, as: "topic" | "idea") =>
  answers.get<number[]>({ text, as }, async () => {
    const [v] = await meaning.read([text], as);
    return [...v!].map((n) => Math.round(n * 1e4) / 1e4);
  });
const writer = (run: number, sampling: any, tag?: string) => (messages: PromptMessage[], schema: object) =>
  answers.get<string>(tag ? { run, messages, tag } : { run, messages }, async () => {
    const { signal } = new AbortController();
    return (await write(await chat.server(signal), messages, { sampling, maxTokens: MAX_IDEA_TOKENS, signal, schema })).text;
  });

const LARGER = [
  "- Use 1 to 3 words, as you would name a folder for it. If they have a word for it, take theirs.",
  "- Use 1 to 3 words, as you would name a folder for it. If they have a word for it, take theirs.\n- It is seldom the idea itself, but what the idea belongs to. What they need, buy, ask, pay, or have to do while they talk about a trip belongs to the trip.",
] as const;
/** The number and the title of an idea together are the key of its answer. */
const byTitle = (larger: boolean, run: number, abouts: any) => async (prompt: PromptMessage[], schema: any) => {
  const titles = [...prompt[1]!.content.split("The ideas:\n")[1]!.matchAll(/^(\d+)\. (.+)$/gm)].map(
    ([, n, t]) => `${n}. ${t!.replace(/["\\]/g, "'")}`,
  );
  const words = Object.values(schema.properties)[0];
  const example = `Answer: {"1. Find a photographer": "Nora's wedding", "2. Long tables under the trees": "Nora's wedding", "3. Ask Paul for his van": "Nora's wedding", "4. The tap that drips": "Bathroom tap", "5. Read before going to sleep": "Reading"}`;
  let system = prompt[0]!.content.replace(/Answer: \{.*\}$/, () => example);
  if (larger) system = system.replace(LARGER[0], () => LARGER[1]);
  const answer = await writer(run, REASON_SAMPLING, "by title")(
    [{ role: "system", content: system }, prompt[1]!],
    { type: "object", properties: Object.fromEntries(titles.map((t) => [t, words])), required: titles, additionalProperties: false },
  );
  abouts.push(answer);
  const values = Object.values(JSON.parse(answer));
  return JSON.stringify(Object.fromEntries(values.map((v, i) => [i + 1, v])));
};

type One = { title: string; notes: string[]; about: string | null };
const show = ({ title, notes }: One) => [title, ...notes.slice(0, 4).map((n) => n.slice(0, 160))].join(" · ");
const GRADES: Record<string, (a: One, b: One) => PromptMessage[]> = {
  none: (a, b) => gradePrompt({ title: a.title, notes: a.notes }, { title: b.title, notes: b.notes }),
  prefix: (a, b) => [gradePrompt(a, b)[0]!, { role: "user", content: `Idea A: ${a.about} · ${show(a)}\nIdea B: ${b.about} · ${show(b)}\nAnswer:` }],
  named: (a, b) => [gradePrompt(a, b)[0]!, { role: "user", content: `Idea A (from their notes on “${a.about}”): ${show(a)}\nIdea B (from their notes on “${b.about}”): ${show(b)}\nAnswer:` }],
  rule: (a, b) => [
    {
      role: "system",
      content: gradePrompt(a, b)[0]!.content.replace(
        "Most pairs are 0 or 1.",
        "Most pairs are 0 or 1. In brackets is what they were talking about. Take it into account: the same words mean little if the two are about different things.",
      ),
    },
    { role: "user", content: `Idea A (${a.about}): ${show(a)}\nIdea B (${b.about}): ${show(b)}\nAnswer:` },
  ],
};
const vectorsOf = async (ideas: any[]) => {
  for (const o of ideas) {
    const m = meaningOf(o);
    o.plain = await vec(m, "topic");
    o.idea = await vec(m, "idea");
    if (!o.about) continue;
    o.first = await vec(`${o.about}\n${m}`, "topic");
    o.alone = await vec(o.about, "topic");
    o.ideaFirst = await vec(`${o.about}\n${m}`, "idea");
  }
};
/** All grades that any way of finding candidates needs. */
const grade = async (ideas: any[], ways: string[], kinds: string[]) => {
  const pairs = [];
  for (const [index, one] of ideas.entries()) {
    const near = new Map<number, Record<string, any>>();
    for (const kind of kinds) {
      const before = ideas.slice(0, index).map((o, at) => ({ id: String(at), vector: new Float32Array(o[kind]) }));
      for (const { id, score } of nearest(new Float32Array(one[kind]), before, CANDIDATES))
        near.set(Number(id), { ...near.get(Number(id)), [kind]: score });
    }
    const some = [...near].map(([to, scores]): Record<string, any> => ({ from: index, to, ...scores }));
    const jobs = some.flatMap((pair) => ways.map((way) => ({ pair, way })));
    // As many at once as the app asks.
    for (let at = 0; at < jobs.length; at += 3)
      await Promise.all(
        jobs.slice(at, at + 3).map(async ({ pair, way }) => {
          pair[way] = gradeOf(await weighed(GRADES[way]!(one, ideas[pair.to])));
        }),
      );
    pairs.push(...some);
  }
  return pairs;
};
const save = (what: object) => {
  appendFileSync(out, `${JSON.stringify(what)}\n`);
  console.log(Object.entries(what).map(([k, v]) => (typeof v === "string" || typeof v === "number" ? `${k} ${v}` : "")).join(" "));
};

test("collect", { timeout: 60 * 60_000 }, async () => {
  writeFileSync(out, "");
  const runs = Number(process.env.LAB_RUNS ?? 3);
  const NAMES: Record<string, string> = { clay: "Pottery studio", app: "Reading app", home: "The new house", life: "Life" };
  for (const [space, { ideas, strong, fine }] of Object.entries(SPACES)) {
    const list = ideas.map((i) => ({ ...i, about: NAMES[space] }));
    await vectorsOf(list);
    save({ set: "lab", space, strong, fine, ideas: list, pairs: await grade(list, ["none", "prefix", "named", "rule"], ["idea", "ideaFirst"]) });
  }
  const sample = Object.entries(TOPICS).flatMap(([subject, list]) => list.map(([, title, notes]) => ({ subject, title, notes, about: null })));
  const dumps = DUMPS_BY_SUBJECT.flatMap((dump, at) => dump.map(([subject, title, ...notes]) => ({ dump: at, subject, title, notes, about: null })));
  for (const [set, list] of [["sample", sample], ["subjects", dumps]] as const) {
    await vectorsOf(list as any[]);
    save({ set, ideas: list, pairs: await grade(list as any[], ["none"], ["idea"]) });
  }
  for (const way of ["numbers", "titles", "larger"]) {
    for (let run = 0; run < runs; run++) {
      const all: any[] = [];
      const raw: string[] = [];
      let ms = 0;
      for (const [dump, sentences] of SMALL_DUMPS.entries()) {
        const text = sentences.map(([, s]) => s).join(" ");
        const model = { write: writer(run, GRAPH_SAMPLING), howLikely: async (p: PromptMessage[]) => yesOf(await weighed(p)) };
        const ideas = await findIdeas(text, new Date("2026-12-25T10:00:00"), model, quiet);
        const started = Date.now();
        const abouts = await findAbouts(text, ideas, way === "numbers" ? writer(run, REASON_SAMPLING) : byTitle(way === "larger", run, raw));
        ms += Date.now() - started;
        let from = 0;
        const places = sentences.map(([subject, s]) => {
          const start = from;
          from += s.length + 1;
          return { subject, start, end: start + s.length };
        });
        for (const [i, idea] of ideas.entries()) {
          const at = places.filter(({ start, end }) => idea.passages.some((o) => o.start < end && o.end > start));
          const subjects = new Set(at.flatMap(({ subject }) => subject ?? []));
          all.push({ dump, title: idea.title, notes: idea.notes, kind: idea.kind, subject: subjects.size === 1 ? [...subjects][0] : null, about: abouts[i] ?? idea.title });
        }
      }
      await vectorsOf(all);
      const linked = way === "larger" && run === 0;
      const pairs = linked ? await grade(all, ["none", "prefix", "named", "rule"], ["idea", "ideaFirst"]) : [];
      const alone = [];
      if (linked)
        for (const dump of SMALL_DUMPS.keys())
          alone.push(await grade(all.filter((o) => o.dump === dump), ["none", "prefix", "named", "rule"], ["ideaFirst"]));
      save({ set: "small", way, run, ms, ideas: all, raw, pairs, alone });
    }
  }
});
