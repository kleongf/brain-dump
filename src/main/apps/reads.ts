import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { AppRead } from "@shared/types";

const KEPT = 200;

/** What other AI apps have read, newest first, in a file of its own. */
export class Reads {
  private all: AppRead[] = [];

  constructor(
    private readonly path: string,
    private readonly onChange: () => void,
    log: (line: string) => void,
  ) {
    try {
      const saved: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (Array.isArray(saved)) this.all = saved as AppRead[];
    } catch (error) {
      // Not the error itself, because it can quote what is in the file.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        log("[apps] The list cannot be read.");
    }
  }

  list(): AppRead[] {
    return this.all;
  }

  /** Throws if it cannot be saved. Then nothing is handed out either. */
  add(read: Omit<AppRead, "id" | "at">): void {
    this.save([{ id: randomUUID(), at: Date.now(), ...read }, ...this.all].slice(0, KEPT));
  }

  clear(): void {
    this.save([]);
  }

  private save(all: AppRead[]): void {
    const unfinished = `${this.path}.new`;
    writeFileSync(unfinished, JSON.stringify(all), { mode: 0o600 });
    renameSync(unfinished, this.path);
    this.all = all;
    this.onChange();
  }
}
