import type { JobStep } from "@shared/types";
import type { Asked } from "../graph/look";
import { meaningOf, type Seen, withAbout } from "../graph/find";
import { yesOf } from "../graph/link";
import { harmless, type PromptMessage } from "../llm";
import { endOf, shortenMiddle } from "./run";

/** The model, as making something uses it. */
export interface Maker extends Asked {
  /** Writes freely, because code in JSON goes wrong more often. */
  writeFile: (prompt: PromptMessage[]) => Promise<string>;
}

/** What the model wants to do next. */
export type Next =
  | { do: "write"; file: string }
  | { do: "run"; command: string; destructive: boolean }
  | { do: "finish"; title: string; result: string };

/** From tests/lab/making. */
export const WORTH_FROM = 0.5;
const TRUE_FROM = 0.5;
export const MAX_STEPS = 14;
/** Of the output of a command that the model gets to see. */
const MAX_SEEN = 1_500;
const MAX_FILE_SEEN = 6_000;

const WORTH = `You get one idea from a person's notes. Could one small Python program, without internet and without asking the person anything, work out something they would be glad to have? Say yes if there is something to calculate, compare, convert, simulate, or lay out as a table or schedule, and the idea has enough in it to do so. Say no if it is about feelings or people, is something they have to do themselves, needs facts that are not in it, or needs a large program. Answer only yes or no.`;

const STEP = `You make something small for a person, from one idea in their notes. You work in an empty folder of your own on their Mac, one step at a time. Answer with JSON for the next step only:
- {"do": "write", "file": …} to write a file, or to write it again. You get to write what is in it right after this.
- {"do": "run", "command": …, "destructive": …} to run a command in the folder, such as python3 plan.py. "destructive" is true if it deletes, moves, or overwrites anything.
- {"do": "finish", "title": …, "result": …} when it works. "title" names what you made in 2 to 6 words. "result" tells the person what came out, in one or two short sentences with the numbers that matter.

Rules:
- Make the smallest thing that is of use. Mostly, that is one Python file that works something out and prints it.
- Only Python's own library is there. There is no internet, and nothing can be installed. Nobody can type anything in, so never use input().
- Run what you wrote before you finish. If it fails, read the error, write the file again, and run it again.
- "result" says only what a command printed. If you had to assume a number, say so.
- Do not delete files, and do not clean up.`;

const FILE = `You make something small for a person, from one idea in their notes. You work in an empty folder of your own. Now you write one file. Answer with the content of the file only, with no words before or after it.
- Keep it short and simple. Python can use only its own library, no internet, and no input().
- Put numbers that you assume at the top, each with a short comment.
- A program prints what it found out, with words and units, so that a person understands it without seeing the code.`;

const TRUE = `You get what a program printed, and what somebody told a person about it. Is that true to what was printed? Answer no if it names a number or a fact that was not printed. Answer only yes or no.`;

const ask = (system: string, content: string): PromptMessage[] => [
  { role: "system", content: system },
  { role: "user", content: harmless(content) },
];

const show = (idea: Seen) =>
  `${withAbout("The idea", idea)}: ${meaningOf({ ...idea, about: null }).replaceAll("\n", " · ")}`;

/** Whether the app should make something for an idea that nobody asked it to. */
export async function isWorthMaking(idea: Seen, model: Asked): Promise<boolean> {
  return yesOf(await model.weigh(ask(WORTH, `${show(idea)}\nAnswer:`))) >= WORTH_FROM;
}

/** What each file says now. The last time that it was written counts. */
export function filesOf(steps: JobStep[]): Map<string, string> {
  return new Map(steps.flatMap((step) => (step.do === "write" ? [[step.file, step.text]] : [])));
}

/** Everything that the model needs to know. It is put together anew each time. */
function soFar(idea: Seen, wish: string, steps: JobStep[]): string {
  const files = [...filesOf(steps)].map(
    ([name, text]) => `The file ${name}:\n${shortenMiddle(text, MAX_FILE_SEEN)}`,
  );
  const ran = steps.findLastIndex(({ do: what }) => what === "run");
  const done = steps.map((step, index) => {
    const number = `${index + 1}. `;
    if (step.do === "write") return `${number}You wrote ${step.file}.`;
    const { command, output } = step;
    // Only the last one matters, and what came out before it takes long to read.
    const seen = shortenMiddle(output, index === ran ? MAX_SEEN : 200) || "Nothing.";
    return `${number}You ran: ${command}\n${endOf(step)}. It printed:\n${seen}`;
  });
  return [
    show(idea),
    wish && `What they want: ${wish}`,
    ...files,
    done.length ? `What you did so far:\n${done.join("\n")}` : "The folder is empty.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const text = (maxLength: number, more: object = {}) => ({
  type: "string",
  minLength: 1,
  maxLength,
  ...more,
});
const form = (what: string, properties: Record<string, object>) => ({
  type: "object",
  properties: { do: { const: what }, ...properties },
  required: ["do", ...Object.keys(properties)],
  additionalProperties: false,
});

/** Only names in its own folder, and none that a program would read by itself. */
const FILE_NAME = "^[A-Za-z0-9_][A-Za-z0-9_-]{0,40}\\.(py|sh|txt|md|csv|json|html|svg)$";
const WRITE = form("write", { file: text(50, { pattern: FILE_NAME }) });
const RUN = form("run", { command: text(300), destructive: { type: "boolean" } });
const FINISH = form("finish", { title: text(60), result: text(400) });

/** The app says what is possible, so the model cannot finish what it never tried. */
export function choices(steps: JobStep[]): object[] {
  const last = steps.at(-1);
  if (!last) return [WRITE];
  if (last.do === "write") return [RUN, WRITE];
  // The same command would only do the same again.
  return last.exitCode === 0 && !last.timedOut ? [FINISH, WRITE, RUN] : [WRITE, RUN];
}

export async function nextStep(
  idea: Seen,
  wish: string,
  steps: JobStep[],
  model: Asked,
): Promise<Next> {
  const prompt = ask(STEP, `${soFar(idea, wish, steps)}\n\nThe next step:`);
  const answer = await model.write(prompt, { anyOf: choices(steps) });
  return JSON.parse(answer) as Next;
}

export async function writeFile(
  idea: Seen,
  wish: string,
  steps: JobStep[],
  file: string,
  model: Maker,
): Promise<string> {
  const prompt = ask(FILE, `${soFar(idea, wish, steps)}\n\nWrite all of ${file} now.`);
  return withoutFence(await model.writeFile(prompt));
}

/** The model likes to put code between marks, whatever it is told. */
export function withoutFence(answer: string): string {
  const [, inside] = /^```[^\n]*\n([\s\S]*?)(?:\n```|$)/m.exec(answer) ?? [];
  return `${(inside ?? answer).trimEnd()}\n`;
}

/** What to tell the person. If the model says more than was printed, they get that instead. */
export async function checkedResult(result: string, output: string, model: Asked): Promise<string> {
  const printed = shortenMiddle(output, MAX_SEEN);
  if (!printed) return result;
  const content = `Printed:\n${printed}\n\nTold: ${result}\nAnswer:`;
  if (yesOf(await model.weigh(ask(TRUE, content))) >= TRUE_FROM) return result;
  return `It printed: ${shortenMiddle(output, 600)}`;
}
