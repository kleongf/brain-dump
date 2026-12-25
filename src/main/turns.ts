/**
 * Lets one thing at a time use the chat model. A question goes ahead of the
 * dumps that are waiting, because somebody is looking at the screen.
 */
export class Turns {
  private busy = false;
  private readonly waiting: { urgent: boolean; go: () => void }[] = [];

  async take<T>(urgent: boolean, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    if (this.busy) {
      await new Promise<void>((resolve, reject) => {
        const turn = { urgent, go: resolve };
        this.waiting.push(turn);
        signal.addEventListener(
          "abort",
          () => {
            const index = this.waiting.indexOf(turn);
            // It may have just been given its turn, and then has to pass it on.
            if (index < 0) return;
            this.waiting.splice(index, 1);
            reject(signal.reason as Error);
          },
          { once: true },
        );
      });
    }
    this.busy = true;
    try {
      return await work();
    } finally {
      const urgentOne = this.waiting.findIndex((turn) => turn.urgent);
      const next = this.waiting.splice(Math.max(urgentOne, 0), 1)[0];
      if (next) next.go();
      else this.busy = false;
    }
  }
}
