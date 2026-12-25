import { FILE_PART_TOKENS } from "../../src/main/config";
import type { PromptMessage } from "../../src/main/llm";

type Change = [from: string, to: string];

/** The app's own prompt, with a few words of its instructions changed. */
const change =
  (...changes: Change[]) =>
  ([system, ...others]: PromptMessage[]): PromptMessage[] => {
    const content = changes.reduce((text, [from, to]) => {
      if (!text.includes(from)) throw new Error(`The app does not say: ${from}`);
      return text.replace(from, () => to);
    }, system!.content);
    return [{ ...system!, content }, ...others];
  };

export interface Variant {
  prompt: (prompt: PromptMessage[]) => PromptMessage[];
  /** How long the parts are that a long dump is cut into. */
  partTokens?: number;
}

/**
 * Ways to ask for the ideas in a dump. Put one that you want to try beside the
 * app's own, such as `shorter: { prompt: change(["2 to 7 words", "2 to 4 words"]) }`. If
 * it does better, it belongs into graph/split.ts.
 */
export const VARIANTS: Record<string, Variant> = {
  app: { prompt: change() },
  // As files are read.
  file: { prompt: change(), partTokens: FILE_PART_TOKENS },
};
