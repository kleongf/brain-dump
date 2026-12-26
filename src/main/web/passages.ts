const PASSAGE_LENGTH = 900;

/**
 * Cut a text into passages of up to about 300 tokens, between paragraphs or
 * lines where possible. Joined together, they are exactly the text again.
 */
export function splitIntoPassages(text: string, length = PASSAGE_LENGTH): string[] {
  const passages: string[] = [];
  let start = 0;
  while (text.length - start > length) {
    const piece = text.slice(start, start + length);
    // Not too early, or there would be many tiny passages.
    const earliest = length / 3;
    const cut = ["\n\n", "\n", ". ", " "]
      .map((mark) => piece.lastIndexOf(mark) + mark.length)
      .find((end) => end > earliest);
    let end = start + (cut ?? length);
    // Never between the two halves of one character, such as an emoji.
    if (/[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    passages.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) passages.push(text.slice(start));
  return passages;
}
