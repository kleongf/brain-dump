import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { SearchService } from "@shared/settings";

/** Electron's safeStorage. Tests bring their own. */
export interface Safe {
  isEncryptionAvailable: () => boolean;
  encryptString: (text: string) => Buffer;
  decryptString: (bytes: Buffer) => string;
}

/**
 * The keys for search services, in a file of their own. They are encrypted with
 * a password that macOS keeps in the keychain, which is only asked for when
 * there is a key.
 */
export class SearchKeys {
  private readonly saved: Partial<Record<SearchService, string>>;

  constructor(
    private readonly path: string,
    private readonly safe: Safe,
    private readonly log: (line: string) => void,
  ) {
    this.saved = this.read();
  }

  private read(): Partial<Record<SearchService, string>> {
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as Partial<Record<SearchService, string>>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        this.log("[keys] The file with the search keys cannot be read.");
      }
      return {};
    }
  }

  has(service: SearchService): boolean {
    return !!this.saved[service];
  }

  get(service: SearchService): string | null {
    const saved = this.saved[service];
    if (!saved) return null;
    try {
      return this.safe.decryptString(Buffer.from(saved, "base64"));
    } catch {
      // Not the error itself, in case it says too much.
      this.log("[keys] A search key cannot be decrypted.");
      return null;
    }
  }

  set(service: SearchService, key: string | null): void {
    if (key === null) delete this.saved[service];
    else {
      if (!this.safe.isEncryptionAvailable()) {
        throw new Error("This Mac can’t keep the key safe right now, so it was not saved.");
      }
      this.saved[service] = this.safe.encryptString(key).toString("base64");
    }
    const unfinished = `${this.path}.new`;
    writeFileSync(unfinished, `${JSON.stringify(this.saved)}\n`, { mode: 0o600 });
    renameSync(unfinished, this.path);
  }
}
