import { MAX_LINKS } from "../config";
import { harmless, type PromptMessage } from "../llm";

/** What the model sees of an idea. */
export interface Seen {
  id: string;
  title: string;
  notes: string[];
}

export interface Links {
  sameAs: string | null;
  links: { to: string; reason: string }[];
}

const SYSTEM = `You connect ideas in a person's graph of ideas.

You get one new idea, and a numbered list of ideas that may have to do with it. Decide for each one:
- same: it is the same idea, said again. Two different things about one topic are not the same idea.
- related: thinking about one would help with the other. A word they share is not enough.
- Otherwise, leave it out.

Answer with one line for each idea that is same or related, best first, and nothing else:
NUMBER same
NUMBER related: why, in 2 to 8 words

At most ${MAX_LINKS} lines. If none fits, answer only: none

Example:
New idea: Grow tomatoes on the balcony
1. Buy a bigger watering can
2. Balcony tomatoes
3. Call the dentist
4. Learn to make pasta sauce

Example answer:
2 same
4 related: the tomatoes could go into it
1 related: the plants will need water`;

const show = ({ title, notes }: Omit<Seen, "id">) =>
  harmless([title, ...notes.slice(0, 4).map((note) => note.slice(0, 160))].join(" · "));

export function linkPrompt(idea: Omit<Seen, "id">, candidates: Seen[]): PromptMessage[] {
  const list = candidates.map((candidate, index) => `${index + 1}. ${show(candidate)}`);
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: `New idea: ${show(idea)}\n${list.join("\n")}` },
  ];
}

/**
 * Read the model's answer. It can only pick from the list, so a link always
 * leads somewhere. Ideas that are too far apart in meaning, or from the same
 * dump, cannot be the same: `canBeSame` says which. Returns null if the answer
 * makes no sense.
 */
export function readLinks(
  answer: string,
  candidates: Seen[],
  canBeSame: (id: string) => boolean,
): Links | null {
  const links: Links["links"] = [];
  let sameAs: string | null = null;
  for (const line of answer.split("\n")) {
    const [, number, word, rest = ""] =
      /^\W*(\d+)\W*\s*(same|related)\b\W*(.*)$/i.exec(line.trim()) ?? [];
    const found = candidates[Number(number) - 1];
    if (!word || !found) continue;
    if (word.toLowerCase() === "same" && canBeSame(found.id)) {
      sameAs ??= found.id;
      continue;
    }
    const reason = rest
      .replace(/\s+/g, " ")
      .replace(/[.\s]+$/, "")
      .slice(0, 80);
    if (links.some(({ to }) => to === found.id)) continue;
    links.push({ to: found.id, reason: reason || "much the same idea" });
  }
  if (!sameAs && !links.length && !/\bnone\b/i.test(answer)) return null;
  return { sameAs, links: links.filter(({ to }) => to !== sameAs).slice(0, MAX_LINKS) };
}
