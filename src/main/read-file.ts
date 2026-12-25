import type { ExtractJob, ExtractResult } from "./extract-worker";
import createWorker from "./extract-worker?nodeWorker";

const TIME_LIMIT_MS = 60_000;

/**
 * Read a file's text in a thread of its own, so that a big or broken file
 * cannot freeze the app.
 */
export function readFileInBackground(name: string, bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = createWorker({ workerData: { name, bytes } satisfies ExtractJob });
    const fail = () => reject(new Error(`“${name}” could not be read.`));
    const timer = setTimeout(() => {
      reject(new Error(`“${name}” took too long to read.`));
      void worker.terminate();
    }, TIME_LIMIT_MS);
    worker.once("message", (result: ExtractResult) => {
      if ("error" in result) reject(new Error(result.error));
      else resolve(result.text);
      void worker.terminate();
    });
    worker.once("error", fail);
    worker.once("exit", () => {
      clearTimeout(timer);
      // Does nothing if there was already a result.
      fail();
    });
  });
}
