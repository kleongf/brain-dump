/**
 * Other ways to ask for the ideas in a dump, made out of the app's own
 * instructions. Those that did better have become the app's own.
 */
const change =
  (...changes: [from: string, to: string][]) =>
  (system: string) =>
    changes.reduce((text, [from, to]) => {
      if (!text.includes(from)) throw new Error(`The app no longer says: ${from}`);
      return text.replace(from, () => to);
    }, system);

const FEWER_TODOS: [string, string][] = [
  [" that they talk about or have to do, and then", " that they talk about, and then"],
  [
    "Something that they have to do, buy, test, or ask somebody is always",
    "What they say they have to do or will do, such as calling, buying, or asking somebody, is always",
  ],
  [
    `What they only might do, a wish, or a plan is an "idea"`,
    `A price, a rule, a wish, a plan, or what they only might do is an "idea"`,
  ],
];

const FEWER_IDEAS: [string, string][] = [
  [
    "Each new thing is an idea of its own, even if all of them belong to the same project.",
    "Each new thing is an idea of its own, even if all of them belong to the same project. But what a thing looks like, costs, or needs is a note on it, and no idea of its own.",
  ],
];

export const VARIANTS: Record<string, (system: string) => string> = {
  app: change(),
  todos: change(...FEWER_TODOS),
  both: change(...FEWER_TODOS, ...FEWER_IDEAS),
};
