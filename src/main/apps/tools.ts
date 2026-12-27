import { z } from "zod";

/**
 * What another AI app can ask for. Only reading, so nothing here may ever
 * change an idea. The other app starts a program of its own for this
 * (server.ts), and it may still be the one of an older version, so what a tool
 * takes can grow, but not change.
 */
export const TOOLS = {
  list_spaces: {
    title: "List spaces",
    description:
      "The spaces of the user's idea graph that you may read, with how much is in them and their topics. Start here when you don't know what there is.",
    input: z.object({}),
  },
  find_ideas: {
    title: "Find ideas",
    description:
      "The user's ideas about something, best first, by words and by meaning. Use it whenever the user mentions their ideas, notes, or brain dumps about something.",
    input: z.object({
      text: z.string().min(1).max(500).describe("What the ideas should be about"),
      space: z.string().max(200).optional().describe("Only in the space with this name"),
    }),
  },
  list_ideas: {
    title: "List ideas",
    description:
      "All ideas of one space, 100 at a time, sorted by topic. Can be narrowed down to a topic or a kind, such as todos.",
    input: z.object({
      space: z.string().max(200).describe("The name of the space"),
      topic: z.string().max(300).optional().describe("Only this topic, named as in list_spaces"),
      kind: z.enum(["idea", "question", "todo", "source", "made"]).optional(),
      skip: z.number().int().min(0).optional().describe("How many to leave out at the start"),
    }),
  },
  read_ideas: {
    title: "Read ideas",
    description:
      "Everything about a few ideas: all notes, the ideas they are linked to and why, what the app found on the web, and what the user said word for word.",
    input: z.object({
      ids: z.array(z.string().max(100)).min(1).max(10).describe("As the other tools give them"),
    }),
  },
} as const;

export type ToolName = keyof typeof TOOLS;

/** One line of JSON from the program to Brain Dump, which answers with one line. */
export const requestSchema = z.object({
  /** What the other app calls itself. Nothing proves it. */
  app: z.string().transform((name) => name.replace(/\s+/g, " ").trim().slice(0, 60) || "An app"),
  call: z.discriminatedUnion("tool", [
    z.object({ tool: z.literal("list_spaces"), input: TOOLS.list_spaces.input }),
    z.object({ tool: z.literal("find_ideas"), input: TOOLS.find_ideas.input }),
    z.object({ tool: z.literal("list_ideas"), input: TOOLS.list_ideas.input }),
    z.object({ tool: z.literal("read_ideas"), input: TOOLS.read_ideas.input }),
  ]),
});

export type AppRequest = z.infer<typeof requestSchema>;
export type Call = AppRequest["call"];
export type Reply = { text: string } | { error: string };
