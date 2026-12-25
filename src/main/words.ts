import { eng, removeStopwords } from "stopword";

/** The words of a text that say what it is about. */
export function tellingWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return removeStopwords(words, eng).filter(
    (word) => word.length > 1 || /\p{N}|[^\p{Script=Latin}]/u.test(word),
  );
}

/** Without its ending, so that "grows" and "growing" are the same. */
export const stemOf = (word: string): string =>
  word.replace(/(?<=.{3})(ings?|ies|es|s|ed|y|e)$/, "").slice(0, 6);

export function searchWords(question: string): string[] {
  return [...new Set(tellingWords(question))].slice(0, 40);
}
