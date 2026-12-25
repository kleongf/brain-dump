import { parentPort, workerData } from "node:worker_threads";
import { readFileText } from "./extract";

export interface ExtractJob {
  name: string;
  bytes: Uint8Array;
}
export type ExtractResult = { text: string } | { error: string };

const { name, bytes } = workerData as ExtractJob;
readFileText(name, bytes).then(
  (text) => parentPort!.postMessage({ text }),
  (error: Error) => parentPort!.postMessage({ error: error.message }),
);
