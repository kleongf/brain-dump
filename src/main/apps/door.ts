import { chmodSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { z } from "zod";
import { type AppRequest, type Reply, requestSchema } from "./tools";

const MAX_REQUEST_LENGTH = 20_000;

/**
 * Where the program of another AI app reaches Brain Dump: a socket in the data
 * folder, which only this user of the Mac can open. It is no port, so neither a
 * web page nor another computer gets to it. While nothing may be read, it is not there.
 */
export class Door {
  private server: Server | null = null;
  private readonly open = new Set<Socket>();

  constructor(
    readonly address: string,
    private readonly answer: (request: AppRequest) => Promise<string>,
    private readonly log: (line: string) => void,
  ) {}

  set(open: boolean): void {
    if (open === (this.server !== null)) return;
    if (!open) return this.close();
    // Left over if the app was cut off. Only one copy of it runs.
    rmSync(this.address, { force: true });
    const server = createServer((socket) => this.welcome(socket));
    server.on("error", (error) => {
      this.log(`[apps] ${String(error)}`);
      if (this.server === server) this.server = null;
    });
    server.listen(this.address, () => chmodSync(this.address, 0o600));
    this.server = server;
  }

  close(): void {
    this.server?.close();
    this.server = null;
    for (const socket of this.open) socket.destroy();
  }

  private welcome(socket: Socket): void {
    this.open.add(socket);
    socket.on("close", () => this.open.delete(socket));
    // The other program may be gone before the answer is there.
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    let line = "";
    const read = (piece: string) => {
      line += piece;
      if (line.length > MAX_REQUEST_LENGTH) return void socket.destroy();
      if (!line.includes("\n")) return;
      socket.off("data", read);
      void this.reply(line).then((reply) => {
        if (!socket.destroyed) socket.end(JSON.stringify(reply));
      });
    };
    socket.on("data", read);
  }

  private async reply(line: string): Promise<Reply> {
    try {
      return { text: await this.answer(requestSchema.parse(JSON.parse(line))) };
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) {
        return {
          error: "Brain Dump does not understand this. It may be a newer or older version.",
        };
      }
      if (error instanceof Refusal) return { error: error.message };
      this.log(`[apps] ${String(error)}`);
      return { error: "Something went wrong in Brain Dump." };
    }
  }
}

/** Its message is for the other app to read. */
export class Refusal extends Error {}
