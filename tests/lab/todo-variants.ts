import type { PromptMessage } from "../../src/main/llm";

/** Other ways to ask whether something is a todo. They get the app's own question. */
const LIST = `A person talks into a notes app. Should this one thing go on their todo list?
Yes, if they said that they have to, should, or will do it, that somebody has to do it, or if they tell themselves to do it: "I have to call Ben", "I'll ask Dana", "get the roof checked", "order new filters", "somebody has to mow the lawn", "sign up before June".
No, if they only tell something, wish for something, might do something, or say what it is, costs, needs, or has to be like: "we could write about it", "maybe a swim every day", "it's 12 euros a month", "it needs its own room", "no phones at dinner", "I'd love to live there".
Answer only yes or no.`;

const EXAMPLES: [said: string, thing: string, answer: "yes" | "no"][] = [
  [
    "Oh and the roof leaks again, I should get it checked.",
    "The leaking roof · It leaks again",
    "yes",
  ],
  [
    "A swim before work would be great, maybe twice a week.",
    "Swim before work · Maybe twice a week",
    "no",
  ],
  [
    "We're out of filters, order the small ones.",
    "Coffee filters · We're out · The small ones",
    "yes",
  ],
  ["The room costs 90 a night and it needs a deposit.", "Pay the deposit · 90 a night", "no"],
  [
    "Somebody has to water the plants in August, I'll ask Dana.",
    "Ask Dana about the plants",
    "yes",
  ],
  ["The invitation has to be funny, no long texts.", "Make the invitation funny", "no"],
  [
    "Sign up before June, last time it was too late.",
    "Sign up deadline · Last time it was too late",
    "yes",
  ],
  ["We could try it with live music and see.", "Try live music", "no"],
];

export const TODO_VARIANTS: Record<string, (prompt: PromptMessage[]) => PromptMessage[]> = {
  app: (prompt) => prompt,
  list: ([, user]) => [{ role: "system", content: LIST }, user!],
  turns: ([system, user]) => [
    system!,
    ...EXAMPLES.flatMap(([said, thing, answer]): PromptMessage[] => [
      { role: "user", content: `They said: ${said}\nThe thing: ${thing}\nAnswer:` },
      { role: "assistant", content: answer },
    ]),
    user!,
  ],
};
