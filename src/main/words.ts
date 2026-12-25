import { eng, removeStopwords } from "stopword";

/** The words of a question that say what it is about. */
export function searchWords(question: string): string[] {
  const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const useful = removeStopwords(words, eng).filter(
    (word) => word.length > 1 || /\p{N}|[^\p{Script=Latin}]/u.test(word),
  );
  return [...new Set(useful)].slice(0, 40);
}
