import { TODO_LIKELY } from "../config";
import { harmless, type PromptMessage } from "../llm";
import { stemOf, tellingWords } from "../words";
import type { Sentence } from "./sentences";
import type { Found } from "./split";

const SYSTEM = `You get what a person said, and one thing out of it. Is this thing a task that they gave themselves? A task is something that they have to do or said they will do, and can tick off a list once it is done. These are no tasks: what something costs, needs, or should be like, a rule, a wish, and what they or others only might do. Answer only yes or no.`;

export function todoPrompt({ title, notes, from }: Found, all: Sentence[]): PromptMessage[] {
  const said = from.map((number) => all[number - 1]!.text).join(" ");
  const thing = [title, ...notes].join(" · ");
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: harmless(`They said: ${said}\nThe thing: ${thing}\nAnswer:`) },
  ];
}

/** This much of an idea has to be in the others for it to say nothing new. */
const SHARE = 2 / 3;

/** Whether other ideas from the same sentences already hold what this one says. */
export function isTold(idea: Found, others: Found[]): boolean {
  const wordsOf = ({ title, notes }: Found) =>
    tellingWords([title, ...notes].join(" ")).map(stemOf);
  const beside = others.filter(({ from }) => from.some((number) => idea.from.includes(number)));
  const known = new Set(beside.flatMap(wordsOf));
  const words = [...new Set(wordsOf(idea))];
  return words.filter((word) => known.has(word)).length >= words.length * SHARE;
}

/**
 * The model calls too many things a todo when it sorts a dump. Asked about one
 * alone, it knows better. What is no todo becomes an idea, unless it was only
 * split off from another one for being a todo.
 */
export async function checkTodos(
  ideas: Found[],
  all: Sentence[],
  howLikely: (prompt: PromptMessage[]) => Promise<number>,
): Promise<Found[]> {
  const checked: Found[] = [];
  const doubtful = new Set<Found>();
  for (const idea of ideas) {
    const isTodo = idea.kind !== "todo" || (await howLikely(todoPrompt(idea, all))) >= TODO_LIKELY;
    const kept: Found = isTodo ? idea : { ...idea, kind: "idea", due: null };
    checked.push(kept);
    if (!isTodo) doubtful.add(kept);
  }
  // One after the other, so that two that say the same do not both go.
  return [...doubtful].reduce((left, idea) => {
    const others = left.filter((other) => other !== idea);
    return isTold(idea, others) ? others : left;
  }, checked);
}
