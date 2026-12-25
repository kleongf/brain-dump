import { eng, removeStopwords } from "stopword";

/** The words of a text that say what it is about. */
export function tellingWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return removeStopwords(words, eng).filter(
    (word) => word.length > 1 || /\p{N}|[^\p{Script=Latin}]/u.test(word),
  );
}

export function searchWords(question: string): string[] {
  return [...new Set(tellingWords(question))].slice(0, 40);
}
