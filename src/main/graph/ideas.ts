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

/** Has the model write something that fits a JSON schema. */
export type Ask = (prompt: PromptMessage[], schema: object) => Promise<string>;

/** Find the ideas in a dump. There is always at least one. */
export async function findIdeas(
  text: string,
  now: Date,
  ask: Ask,
  log: (line: string) => void,
): Promise<Idea[]> {
  const sentences = cutSentences(text);

  /** Have the model look again at what it left out, if there is anything. */
  const addMissed = async (part: DumpPart, answer: string, found: Found[]) => {
    const numbers = missed(part, found);
    if (!numbers.length) return found;
    const more = await ask(missedPrompt(part, answer, numbers), ideasSchema(part));
    return joinIdeas(sentences, found, readIdeas(more, sentences, part, now) ?? []);
  };

  let ideas: Found[] = [];
  let understood = false;
  for (const part of cutParts(sentences)) {
    // A second try, because a model that is this small now and then slips.
    for (let attempt = 1; attempt <= 2; attempt++) {
      const answer = await ask(splitPrompt(part), ideasSchema(part));
      const found = readIdeas(answer, sentences, part, now);
      if (!found) {
        log(`[dump] could not read attempt ${attempt}: ${answer.slice(0, 300)}`);
        continue;
      }
      understood = true;
      ideas = joinIdeas(sentences, ideas, await addMissed(part, answer, found));
      break;
    }
  }
  if (!ideas.length && understood) log("[dump] no idea names its sentences");
  return ideas.length ? withoutRepeats(ideas) : [wholeDump(text)];
}
