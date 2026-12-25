import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

/**
 * Keeps what the model answered, so that everything the app does with it can
 * be tried again in seconds, and without the model.
 */
export class Recording {
  private readonly answers = new Map<string, unknown>();

  constructor(
    private readonly path: string | undefined,
    /** Takes all answers from the file, and never asks the model. */
    readonly replay: boolean,
  ) {
    if (!path || !existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
      const { key, answer } = JSON.parse(line) as { key: string; answer: unknown };
      this.answers.set(key, answer);
    }
  }

  async get<T>(question: unknown, ask: () => Promise<T>): Promise<T> {
    const key = createHash("sha256").update(JSON.stringify(question)).digest("hex").slice(0, 24);
    if (this.answers.has(key)) return this.answers.get(key) as T;
    if (this.replay) throw new Error(`Never asked before: ${JSON.stringify(question)}`);
    const answer = await ask();
    this.answers.set(key, answer);
    if (this.path) appendFileSync(this.path, `${JSON.stringify({ key, answer })}\n`);
    return answer;
  }
}
