import { parentPort, workerData } from "node:worker_threads";
import { type Page, readWebPage } from "./read";

export interface PageJob {
  address: string;
  allowLocal: boolean;
  /** Also reads plain text, tables, and JSON. */
  anyText?: boolean;
}
/** Null if it could not be opened, or has no text. */
export type PageResult = Page | null;

const { address, allowLocal, anyText } = workerData as PageJob;
// The app ends the thread when it takes too long.
void readWebPage(address, { signal: new AbortController().signal, allowLocal, anyText })
  .catch(() => null)
  .then((page) => parentPort!.postMessage(page satisfies PageResult));
