/* eslint-disable */
// Throwaway: collects raw answers, to try numbers without the models.
import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { CANDIDATES, GRAPH_SAMPLING, MAX_IDEA_TOKENS, REASON_SAMPLING } from "../../src/main/config";
import { findAbouts } from "../../src/main/graph/about";
import { meaningOf, nearest } from "../../src/main/graph/find";
import { findIdeas } from "../../src/main/graph/ideas";
import { gradeOf, gradePrompt, samePrompt, yesOf } from "../../src/main/graph/link";
import { fitsPrompt } from "../../src/main/graph/ask";
import { stemOf, tellingWords } from "../../src/main/words";
import { DUMPS } from "../trial/dumps";
import { ASKED } from "./questions";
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

type One = { title: string; notes: string[]; about: string | null };
const show = ({ title, notes }: One) => [title, ...notes.slice(0, 4).map((n) => n.slice(0, 160))].join(" · ");
const GRADES: Record<string, (a: One, b: One) => PromptMessage[]> = {
  ruleNone: (a, b) => [GRADES.rule!(a, b)[0]!, { role: "user", content: `Idea A: ${show(a)}\nIdea B: ${show(b)}\nAnswer:` }],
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
const inBrackets = (p: PromptMessage[], ...abouts: string[]): PromptMessage[] => {
  let at = 0;
  return [p[0]!, { role: "user", content: p[1]!.content.replace(/^(Idea [AB]|The idea):/gm, (all) => `${all.slice(0, -1)} (${abouts[at++]}):`) }];
};
/** How likely two ideas are the same, for those that are alike. */
const same = async (ideas: any[]) => {
  const pairs = [];
  for (const [from, one] of ideas.entries())
    for (const [to, other] of ideas.slice(0, from).entries()) {
      const dot = (k: string) => one[k].reduce((sum: number, x: number, i: number) => sum + x * other[k][i], 0);
      const scores = { idea: dot("idea"), ideaFirst: dot("ideaFirst") };
      if (Math.max(scores.idea, scores.ideaFirst) < 0.62) continue;
      const p = samePrompt(one, other);
      pairs.push({ from, to, ...scores, same: yesOf(await weighed(p)), sameAbout: yesOf(await weighed(inBrackets(p, one.about, other.about))) });
    }
  return pairs;
};
/** Questions, with all ideas that are somewhat alike. */
const asked = async (ideas: any[], questions: string[]) => {
  const result = [];
  for (const question of questions) {
    const q = await vec(question, "question" as any);
    const rated: any[] = [];
    for (const [at, one] of ideas.entries()) {
      const dot = (k: string) => one[k].reduce((sum: number, x: number, i: number) => sum + x * q[i]!, 0);
      rated.push({ at, idea: dot("idea"), ideaFirst: dot("ideaFirst") } as Record<string, number>);
    }
    const near = new Set(["idea", "ideaFirst"].flatMap((k) => rated.toSorted((a, b) => b[k]! - a[k]!).slice(0, 10)));
    for (const one of near) {
      const p = fitsPrompt(question, ideas[one.at!]);
      one.fits = yesOf(await weighed(p));
      one.fitsAbout = yesOf(await weighed(inBrackets(p, ideas[one.at!].about)));
    }
    result.push({ question, rated });
  }
  return result;
};
const save = (what: object) => {
  appendFileSync(out, `${JSON.stringify(what)}\n`);
  console.log(Object.entries(what).map(([k, v]) => (typeof v === "string" || typeof v === "number" ? `${k} ${v}` : "")).join(" "));
};


const SMALL_ASKED: [question: string, subject: string][] = [
  ["podcast", "podcast"],
  ["What do we still need for the kayak trip?", "kayak"],
  ["ideas for the café", "café"],
  ["What do I have to do for the new apartment?", "moving"],
  ["puppy", "puppy"],
  ["mom's birthday", "birthday"],
  ["What did I want to do for my talk?", "talk"],
  ["street party", "party"],
  ["How can the newsletter get better?", "newsletter"],
  ["repair evening", "repair"],
  ["Christmas", "christmas"],
  ["half marathon", "running"],
  ["What is missing in my thesis?", "thesis"],
  ["rules of the game", "game"],
  ["the new kitchen", "kitchen"],
  ["learning Portuguese", "portuguese"],
  ["my taxes", ""],
  ["trip to Norway", ""],
  ["What did the doctor say about my back?", ""],
];
test("collect", { timeout: 60 * 60_000 }, async () => {
  writeFileSync(out, "");
  const runs = Number(process.env.LAB_RUNS ?? 3);
  const ways = ["none", "ruleNone", "rule"];
  const kinds = ["idea", "ideaFirst"];
  for (const [space, { ideas, strong, fine }] of Object.entries(SPACES)) {
    const list: any[] = ideas.map((i) => {
      const words = new Set(tellingWords([i.title, ...i.notes].join(" ")).map(stemOf));
      const share = DUMPS.map(({ text }) => new Set(tellingWords(text).map(stemOf).filter((w) => words.has(w))).size);
      return { ...i, kind: "idea", passages: [{ start: 0, end: 1 }], dump: share.indexOf(Math.max(...share)) };
    });
    for (const dump of new Set(list.map((o) => o.dump))) {
      const those = list.filter((o) => o.dump === dump);
      const abouts = await findAbouts(DUMPS[dump]!.text, those, writer(0, REASON_SAMPLING));
      those.forEach((o, i) => (o.about = abouts[i] ?? o.title));
    }
    await vectorsOf(list);
    const questions = ASKED[space as keyof typeof ASKED]!;
    save({ set: "lab", space, strong, fine, ideas: list, pairs: await grade(list, ways, kinds), same: await same(list), questions, asked: await asked(list, questions.map(([q]) => q)) });
  }
  const sample = Object.entries(TOPICS).flatMap(([subject, list], at) => list.map(([, title, notes]) => ({ dump: at, subject, title, notes })));
  const dumps = DUMPS_BY_SUBJECT.flatMap((dump, at) => dump.map(([subject, title, ...notes]) => ({ dump: at, subject, title, notes })));
  for (const [set, list] of [["sample", sample], ["subjects", dumps]] as [string, any[]][]) {
    for (const dump of new Set(list.map((o) => o.dump))) {
      const those = list.filter((o) => o.dump === dump);
      const text = those.map((o) => [o.title, ...o.notes].join(". ")).join(". ");
      const abouts = await findAbouts(text, those.map((o) => ({ ...o, passages: [{ start: 0, end: 1 }] })), writer(0, REASON_SAMPLING));
      those.forEach((o, i) => (o.about = abouts[i] ?? o.title));
    }
    await vectorsOf(list);
    save({ set, ideas: list, pairs: await grade(list, ways, kinds) });
  }
  for (let run = 0; run < runs; run++) {
    const all: any[] = [];
    for (const [dump, sentences] of SMALL_DUMPS.entries()) {
      const text = sentences.map(([, s]) => s).join(" ");
      const model = { write: writer(run, GRAPH_SAMPLING), howLikely: async (p: PromptMessage[]) => yesOf(await weighed(p)) };
      const ideas = await findIdeas(text, new Date("2026-12-25T10:00:00"), model, quiet);
      const abouts = await findAbouts(text, ideas, writer(run, REASON_SAMPLING));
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
    const alone = [];
    for (const dump of SMALL_DUMPS.keys()) alone.push(await grade(all.filter((o) => o.dump === dump), ["rule"], ["ideaFirst"]));
    save({
      set: "small", run, ideas: all, pairs: await grade(all, run ? ["rule"] : ways, run ? ["ideaFirst"] : kinds), alone, same: await same(all),
      ...(run ? {} : { questions: SMALL_ASKED.map(([q, subject]) => [q, all.flatMap((o, at) => (o.subject === subject ? [at] : []))]), asked: await asked(all, SMALL_ASKED.map(([q]) => q)) }),
    });
  }
});
