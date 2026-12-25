import { net } from "electron";
import type { WebPage } from "@shared/types";
import { MAX_FILE_BYTES } from "@shared/types";

const TIME_LIMIT_MS = 30_000;
/** Plenty for text. Longer ones would take the window too long to read. */
const MAX_HTML_BYTES = 5_000_000;

/**
 * Download a page, because the user has added its address. Nothing else in the
 * app opens web pages. No cookies go along, so the website does not learn more
 * than that somebody reads it.
 */
export async function openPage(address: string): Promise<WebPage> {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !["https:", "http:"].includes(url.protocol)) {
    throw new Error("This is not the address of a web page.");
  }
  const where = `“${url.hostname}”`;
  const response = await net
    .fetch(url.href, {
      credentials: "omit",
      headers: { Accept: "text/html,application/pdf,text/*;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    })
    .catch((error: unknown) => {
      throw new Error(`${where} could not be reached.`, { cause: error });
    });
  if (!response.ok) {
    void response.body?.cancel();
    const refused = [401, 403, 429, 451, 503].includes(response.status);
    throw new Error(
      refused
        ? `${where} does not show this page to the app. You can copy its text into the box.`
        : `${where} has no such page (error ${response.status}).`,
    );
  }
  const type = (response.headers.get("content-type") ?? "").toLowerCase();
  const isHtml = !type || type.includes("html");
  const bytes = await download(response, isHtml ? MAX_HTML_BYTES : MAX_FILE_BYTES).catch(
    (error: unknown) => {
      throw new Error(`${where} stopped answering.`, { cause: error });
    },
  );
  if (!bytes) throw new Error(`This page from ${where} is too large.`);
  if (isHtml) return { html: decode(bytes, type) };
  return { fileName: fileNameOf(url), bytes };
}

/** Null if there is too much of it. */
async function download(response: Response, limit: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  if (!response.body) return new Uint8Array();
  for await (const part of response.body) {
    size += part.length;
    // Leaving the loop also ends the download.
    if (size > limit) return null;
    parts.push(part);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

function fileNameOf(url: URL): string {
  const name = url.pathname.split("/").at(-1);
  try {
    return decodeURIComponent(name ?? "") || url.hostname;
  } catch {
    return name || url.hostname;
  }
}

/** The way its header, or the page itself, says. */
export function decode(bytes: Uint8Array, type: string): string {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const name =
    /charset=["']?([\w-]+)/.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1];
  try {
    return new TextDecoder(name ?? "utf-8").decode(bytes);
  } catch {
    // It names an encoding that does not exist.
    return new TextDecoder().decode(bytes);
  }
}
