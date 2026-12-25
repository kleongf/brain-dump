import { expect, test } from "vitest";
import { Turns } from "../../src/main/turns";

const never = new AbortController().signal;

test("one at a time, and whoever is urgent goes first", async () => {
  const turns = new Turns();
  const order: string[] = [];
  let running = 0;
  const work = (name: string, urgent = false, signal = never) =>
    turns.take(urgent, signal, async () => {
      expect(++running).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(name);
      running--;
    });
  const stop = new AbortController();
  const all = [work("first"), work("second"), work("stopped", false, stop.signal)];
  const failed = expect(all[2]).rejects.toThrow("enough");
  all.push(work("urgent", true));
  stop.abort(new Error("enough"));
  await failed;
  await Promise.all([all[0], all[1], all[3]]);
  expect(order).toEqual(["first", "urgent", "second"]);
  await work("later");
  expect(order.at(-1)).toBe("later");
});

test("a failure lets the next one go", async () => {
  const turns = new Turns();
  const bad = turns.take(false, never, () => Promise.reject(new Error("no")));
  const good = turns.take(false, never, () => Promise.resolve("yes"));
  await expect(bad).rejects.toThrow("no");
  expect(await good).toBe("yes");
});
