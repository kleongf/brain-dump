import {
  ALIKE_COUNTS,
  HELPS_AT_ALL,
  HELPS_FROM,
  HELPS_GRADE,
  HELPS_SURELY,
  LINK_FROM,
  MAX_LINKS,
  ONLY_LINK_FROM,
} from "../config";
import { harmless, type PromptMessage } from "../llm";
import { stemOf, tellingWords } from "../words";
import type { PlannedLink } from "../db";
import { type Seen, withAbout } from "./find";

export interface Links {
  sameAs: string | null;
  links: PlannedLink[];
}

const TWO = "You get two ideas from one person's notes.";

const GRADE = `${TWO} Decide how closely they belong together. Answer with one digit:
3 = one is a part, a cause, a solution, a next step, or a cost of the other
2 = whoever works on one would want to look at the other
1 = only the same broad area, or they share a word
0 = nothing to do with each other
Most pairs are 0 or 1. In brackets is what they were talking about. Take it into account: the same words mean little if the two are about different things.`;

const SAME = `${TWO} Are they one and the same idea, written down twice, so that they should be put together? Two steps, two parts, or two examples of one plan are different ideas. Answer only yes or no.`;

const HELPS = `People write down thoughts on different days and forget them. You get two from one person. Decide if the app should say "by the way, you once wrote this", because one could help with the other, explain it, or get in its way. Look at what they mean, and not at the words that they share. The same word, day, place, or broad area is not enough. Answer only yes or no.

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

const REASON = `${TWO} Name what both of them are about, in 1 to 4 words, so that it fits behind "Both are about". Be as exact as you can. Answer with those words only.

Example:
Idea A: Buy pots of 20 liters · Clay ones dry out
Idea B: Grow tomatoes on the balcony · They need room for roots
Answer: pots for the tomatoes`;

const show = (name: string, idea: Seen) =>
  `${withAbout(name, idea)}: ${[idea.title, ...idea.notes.slice(0, 4).map((note) => note.slice(0, 160))].join(" · ")}`;

/** The new idea comes first, so that the model has to read it only once. */
const askAbout =
  (system: string) =>
  (idea: Seen, other: Seen): PromptMessage[] => [
    { role: "system", content: system },
    {
      role: "user",
      content: harmless(`${show("Idea A", idea)}\n${show("Idea B", other)}\nAnswer:`),
    },
  ];

export const gradePrompt = askAbout(GRADE);
export const samePrompt = askAbout(SAME);
const askWithoutAbout = (system: string) => (idea: Seen, other: Seen) =>
  askAbout(system)({ ...idea, about: null }, { ...other, about: null });
/** What they are about is different, and that would only count against them. */
export const helpsPrompt = askWithoutAbout(HELPS);
/** "Both about the podcast" would otherwise be the reason for every link there. */
export const reasonPrompt = askWithoutAbout(REASON);

/** The average of the grades that the model might have given. */
export function gradeOf(likely: Record<string, number>): number {
  const grades = [0, 1, 2, 3].map((grade) => likely[grade] ?? 0);
  const all = grades.reduce((sum, one) => sum + one, 0);
  return all ? grades.reduce((sum, one, grade) => sum + one * grade, 0) / all : 0;
}

export function yesOf({ yes = 0, no = 0 }: Record<string, number>): number {
  return yes + no ? yes / (yes + no) : 0;
}

/** How much two ideas belong together. `likeness` is the cosine of what they mean. */
export const closeness = (likeness: number, grade: number) => likeness * ALIKE_COUNTS + grade;

export interface Rating {
  closeness: number;
  /** How likely one helps with the other. Only asked if they are about different things. */
  helps?: number;
}

/** Without the second question, there would be no link between these two. */
export const onlyHelps = ({ closeness }: Rating) => closeness < ONLY_LINK_FROM;

/** `ask` says how likely each word is to be the model's answer. */
export async function rate(
  idea: Seen,
  other: Seen,
  likeness: number,
  ask: (prompt: PromptMessage[]) => Promise<Record<string, number>>,
): Promise<Rating> {
  const grade = gradeOf(await ask(gradePrompt(idea, other)));
  const rating = { closeness: closeness(likeness, grade) };
  if (isAboutSame(idea, other) || grade < HELPS_GRADE) return rating;
  // The model leans towards yes or no, depending on which of them comes first.
  const there = yesOf(await ask(helpsPrompt(idea, other)));
  // Then not even a clear yes would be enough.
  if ((there + 1) / 2 < HELPS_FROM && rating.closeness < ONLY_LINK_FROM) return rating;
  const back = yesOf(await ask(helpsPrompt(other, idea)));
  return { ...rating, helps: (there + back) / 2 };
}

/**
 * Best first. An idea that fits nowhere well still gets its best link, if it
 * makes some sense. The last places are for something else that it helps with.
 */
export function chooseLinks<T extends Rating>(rated: T[]): T[] {
  const sorted = rated
    .filter(({ helps = 1 }) => helps >= HELPS_AT_ALL)
    .toSorted((one, other) => other.closeness - one.closeness);
  const good = sorted.filter(({ closeness }) => closeness >= LINK_FROM).slice(0, MAX_LINKS);
  const close = good.length
    ? good
    : sorted.slice(0, 1).filter((one) => one.closeness >= ONLY_LINK_FROM);
  const helpful = sorted
    .filter((one) => (one.helps ?? 0) >= HELPS_FROM && !close.includes(one))
    .toSorted((one, other) => other.helps! - one.helps!)
    .filter(({ helps }, index) => index === 0 || helps! >= HELPS_SURELY)
    .slice(0, MAX_LINKS - 1);
  return [...close.slice(0, MAX_LINKS - helpful.length), ...helpful];
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const isTitle = ({ title }: Seen, text: string) => plain(title) === plain(text);

export const isAboutSame = (one: Seen, other: Seen) =>
  plain(one.about ?? "") === plain(other.about ?? "");

/** "The list" for the party is not "The list" of books. */
export const sameName = (one: Seen, other: Seen) =>
  isTitle(one, other.title) && (!one.about || !other.about || isAboutSame(one, other));

/** Longer than this, it is no name for what two ideas share, but a whole story. */
const LONGEST_REASON = 60;

/**
 * What both ideas are about. If the answer only repeats the name of one, a word
 * that they share says more.
 */
export function readReason(answer: string, idea: Seen, other: Seen): string {
  const about = answer
    .split("\n")[0]!
    .replace(/^\W*(?:both (?:are )?about\s+)?|[\s.]+$/gi, "")
    .replace(/\s+/g, " ");
  const all = ({ title, notes }: Seen) => [title, ...notes].join(" ");
  const isName = [idea, other].some((one) => isTitle(one, about));
  if (about && !isName && about.length <= LONGEST_REASON) {
    // It starts with a small letter, unless they write that word with a large one.
    const [first] = about.split(/[^\p{L}\p{N}]/u);
    const small = first!.toLowerCase();
    const words = `${all(idea)} ${all(other)}`.split(/[^\p{L}\p{N}]+/u);
    const isPlain = words.includes(small) || !words.includes(first!);
    return `both about ${isPlain ? small + about.slice(small.length) : about}`;
  }
  const [here, there] = [idea, other].map((one) => tellingWords(all(one)));
  const both = new Set(there!.map(stemOf));
  // A word in a name says what an idea is about. One in the notes may be anything.
  const names = new Set(tellingWords(`${idea.title} ${other.title}`));
  const shared = here!.find((word) => word.length > 3 && names.has(word) && both.has(stemOf(word)));
  if (shared) return `both about ${shared}`;
  return idea.about && idea.about === other.about ? `both about ${idea.about}` : "";
}
