import type { PromptMessage } from "../llm";
import { missed, missedPrompt } from "./missed";
import { cutSentences } from "./sentences";
import {
  cutParts,
  type DumpPart,
  type Found,
  type Idea,
  ideasSchema,
  joinIdeas,
  readIdeas,
  splitPrompt,
  wholeDump,
  withoutRepeats,
} from "./split";
import { checkTodos } from "./todo";

export interface Sorter {
  /** Has the model write something that fits a JSON schema. */
  write: (prompt: PromptMessage[], schema: object) => Promise<string>;
  /** How likely the model would answer yes, from 0 to 1. */
  howLikely: (prompt: PromptMessage[]) => Promise<number>;
}

/** Find the ideas in a dump. There is always at least one. */
export async function findIdeas(
  text: string,
  now: Date,
  model: Sorter,
  log: (line: string) => void,
): Promise<Idea[]> {
  const sentences = cutSentences(text);

  /** Have the model look again at what it left out, if there is anything. */
  const addMissed = async (part: DumpPart, answer: string, found: Found[]) => {
    const numbers = missed(part, found);
    if (!numbers.length) return found;
    const more = await model.write(missedPrompt(part, answer, numbers), ideasSchema(part));
    return joinIdeas(sentences, found, readIdeas(more, sentences, part, now) ?? []);
  };

  let ideas: Found[] = [];
  let understood = false;
  for (const part of cutParts(sentences)) {
    // A second try, because a model that is this small now and then slips.
    for (let attempt = 1; attempt <= 2; attempt++) {
      const answer = await model.write(splitPrompt(part), ideasSchema(part));
      const found = readIdeas(answer, sentences, part, now);
      if (!found) {
        log(`[dump] could not read attempt ${attempt}: ${answer.slice(0, 300)}`);
        continue;
      }
      understood = true;
      const whole = await addMissed(part, answer, found);
      const checked = await checkTodos(whole, sentences, model.howLikely);
      ideas = joinIdeas(sentences, ideas, checked);
      break;
    }
  }
  if (!ideas.length && understood) log("[dump] no idea names its sentences");
  return ideas.length ? withoutRepeats(ideas) : [wholeDump(text)];
}
