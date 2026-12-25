import { harmless, type PromptMessage } from "../llm";
import { tellingWords } from "../words";
import { passagesOf, type Sentence } from "./sentences";
import { type DumpPart, type Found, splitPrompt } from "./split";

/** A sentence with fewer words that say something is not worth asking again. */
const FEWEST = 3;
/** This much of what a sentence says has to be missing. */
const SHARE = 0.6;

/** The first letters are enough, so that "growing" is found in "grow". */
const stem = (word: string) => word.slice(0, 4);

/**
 * The numbers of the sentences that got lost. A small model tends to skip
 * things in a long dump, or to name a sentence without writing down what it
 * says. The graph would then miss something that the person did say.
 */
export function missed({ sentences, first }: DumpPart, ideas: Found[]): number[] {
  return sentences.flatMap(({ text }, index) => {
    const number = first + index;
    const naming = ideas.filter(({ from }) => from.includes(number));
    // One that no idea names may still be in there, under a neighbor's number.
    const written = (naming.length ? naming : ideas).flatMap(({ title, notes }) => [
      title,
      ...notes,
    ]);
    const kept = new Set(tellingWords(written.join(" ")).map(stem));
    const words = [...new Set(tellingWords(text).map(stem))];
    const lost = words.filter((word) => !kept.has(word));
    return lost.length >= FEWEST && lost.length >= words.length * SHARE ? [number] : [];
  });
}

/** Ask once more, about those sentences alone. */
export function missedPrompt(part: DumpPart, answer: string, numbers: number[]): PromptMessage[] {
  const lines = numbers.map(
    (number) => `${number}. ${harmless(part.sentences[number - part.first]!.text)}`,
  );
  return [
    ...splitPrompt(part),
    { role: "assistant", content: answer },
    {
      role: "user",
      content: `Some of what they said is not in your answer yet:
${lines.join("\n")}

Write down what is missing, in the same form. If it belongs to an idea that you already have, use exactly the same name, and write only the new notes. If it says nothing worth keeping, answer only: none`,
    },
  ];
}

/** Put what was found the second time with the rest. */
export function addMissed(all: Sentence[], ideas: Found[], more: Found[]): Found[] {
  const result = [...ideas];
  for (const extra of more) {
    const at = result.findIndex(({ title }) => title.toLowerCase() === extra.title.toLowerCase());
    if (at < 0) {
      result.push(extra);
      continue;
    }
    const idea = result[at]!;
    const from = [...new Set([...idea.from, ...extra.from])];
    result[at] = {
      ...idea,
      notes: [...new Set([...idea.notes, ...extra.notes])],
      due: idea.due ?? (idea.kind === "todo" ? extra.due : null),
      from,
      passages: passagesOf(all, from),
    };
  }
  return result;
}
