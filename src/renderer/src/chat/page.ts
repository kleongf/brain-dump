import { Readability } from "@mozilla/readability";

/** The address, if that is all there is in a text. */
export function webAddress(text: string): string | null {
  const address = text.trim();
  if (!/^(https?:\/\/|www\.)\S+$/i.test(address)) return null;
  const whole = /^www\./i.test(address) ? `https://${address}` : address;
  return URL.canParse(whole) ? new URL(whole).href : null;
}

const NEW_LINE_AFTER =
  "address, article, blockquote, dd, div, dt, figcaption, h1, h2, h3, h4, h5, h6, header, hr, li, p, pre, section, td, th, tr";

/** The title and the main text of a page, without its menus and adverts. */
export function readPage(html: string): { title: string; text: string } {
  // Nothing in such a document runs or is loaded.
  const page = new DOMParser().parseFromString(html, "text/html");
  const name = page.title.trim();
  leaveOutSources(page);
  // It takes the document apart, so it gets one of its own.
  const article = new Readability<Node>(page.cloneNode(true) as Document, {
    serializer: (content) => content,
  }).parse();
  const { content } = article ?? {};
  const text = content ? textOf(content) : "";
  if (text) return { title: article?.title?.trim() || name, text };
  // It found no article, as on a page that is only a list.
  for (const part of page.querySelectorAll("script, style, noscript, template, nav, footer")) {
    part.remove();
  }
  return { title: name, text: textOf(page.body) };
}

const SOURCES =
  /^(references|citations|footnotes|notes and references|sources|bibliography|works cited|further reading|external links|see also)\W*$/i;

/**
 * Each source that an article names would become an idea of its own, and there
 * can be more of them than of anything else.
 */
function leaveOutSources(page: Document): void {
  const lists = "ol.references, .reflist, .refbegin, [role=doc-endnotes], [role=doc-bibliography]";
  // The last two are the links for editing and the boxes at the end on Wikipedia.
  for (const part of page.querySelectorAll(`${lists}, .mw-editsection, .navbox`)) part.remove();
  // Such as [12] or [note 3].
  for (const mark of page.querySelectorAll("sup")) {
    if (/^\s*\[[\w\s]{1,12}\]\s*$/.test(mark.textContent)) mark.remove();
  }
  const headings = [...page.querySelectorAll("h2, h3, h4, h5, h6")];
  for (const [index, heading] of headings.entries()) {
    // It may have gone with the one above it.
    if (!heading.isConnected || !SOURCES.test(heading.textContent.trim())) continue;
    // Up to the next heading that is not below this one.
    const next = headings.slice(index + 1).find(({ tagName }) => tagName <= heading.tagName);
    const range = page.createRange();
    range.setStartBefore(heading);
    if (next) range.setEndBefore(next);
    else range.setEndAfter(heading.closest("article, main, body")!.lastChild!);
    range.deleteContents();
  }
}

/** Like what one sees: a line for each paragraph, however the page is written. */
function textOf(root: Node): string {
  const parts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (parts.nextNode()) {
    const part = parts.currentNode as Text;
    if (!part.parentElement?.closest("pre")) part.data = part.data.replace(/\s+/g, " ");
  }
  const { ownerDocument } = root;
  if (root instanceof Element) {
    for (const block of root.querySelectorAll(NEW_LINE_AFTER)) block.append("\n");
    for (const line of root.querySelectorAll("br"))
      line.replaceWith(ownerDocument!.createTextNode("\n"));
  }
  return (root.textContent ?? "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .trim();
}
