import type { PromptMessage } from "../../src/main/llm";

interface Way {
  /** How the model is asked. Without it, it is not. */
  change?: {
    ask: (prompt: PromptMessage[], schema: object) => { prompt: PromptMessage[]; schema: object };
    read: (answer: string) => string;
  };
  /** What the model for meaning gets to read. */
  textOf: (idea: string, about: string | null) => string;
}

const asItIs: NonNullable<Way["change"]> = {
  ask: (prompt, schema) => ({ prompt, schema }),
  read: (answer) => answer,
};
/** First lists the larger things, as it does with the ideas of a dump. */
const listFirst: NonNullable<Way["change"]> = {
  ask: ([system, user], schema) => ({
    prompt: [
      {
        ...system!,
        content: system!.content
          .replace(
            "Say for each idea what it is about:",
            'First list what they talk about, under "things", and then say for each idea which of these it is about:',
          )
          .replace(
            /Answer: (\{.*\})$/,
            'Answer: {"things": ["Nora\'s wedding", "Bathroom tap", "Reading"], "ideas": $1}',
          ),
      },
      user!,
    ],
    schema: {
      type: "object",
      properties: {
        things: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 40 },
          minItems: 1,
          maxItems: 12,
        },
        ideas: schema,
      },
      required: ["things", "ideas"],
      additionalProperties: false,
    },
  }),
  read: (answer) => {
    try {
      return JSON.stringify((JSON.parse(answer) as { ideas: unknown }).ideas);
    } catch {
      return "";
    }
  },
};
const first = (idea: string, about: string | null) => (about ? `${about}\n${idea}` : idea);
const labeled = (idea: string, about: string | null) => (about ? `${about}: ${idea}` : idea);

export const ABOUTS: Record<string, Way> = {
  before: { textOf: (idea) => idea },
  app: { change: asItIs, textOf: first },
  "app, labeled": { change: asItIs, textOf: labeled },
  "app, twice": { change: asItIs, textOf: (idea, about) => first(first(idea, about), about) },
  "app, alone": { change: asItIs, textOf: (idea, about) => about ?? idea },
  "list first": { change: listFirst, textOf: first },
};
