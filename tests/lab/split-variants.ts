type Change = [from: string, to: string];

/** The app's own instructions, with a few words changed. */
const change =
  (...changes: Change[]) =>
  (system: string) =>
    changes.reduce((text, [from, to]) => {
      if (!text.includes(from)) throw new Error(`The app does not say: ${from}`);
      return text.replace(from, () => to);
    }, system);

/**
 * Ways to ask for the ideas in a dump. Put one that you want to try beside the
 * app's own, such as `shorter: change(["2 to 7 words", "2 to 4 words"])`. If
 * it does better, it belongs into graph/split.ts.
 */
export const VARIANTS: Record<string, (system: string) => string> = {
  app: change(),
};
