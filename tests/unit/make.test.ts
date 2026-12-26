import type { JobStep } from "@shared/types";
import { expect, test } from "vitest";
import { checkedResult, choices, filesOf, nextStep, withoutFence } from "../../src/main/make/steps";
import { shortenMiddle } from "../../src/main/make/run";

const wrote = (file: string, text: string): JobStep => ({ do: "write", file, text });
const ran = (exitCode: number, output = ""): JobStep => ({
  do: "run",
  command: "python3 a.py",
  flag: null,
  state: "ran",
  output,
  exitCode,
  timedOut: false,
});
const offered = (steps: JobStep[]) =>
  choices(steps).map(
    (one) => (one as { properties: { do: { const: string } } }).properties.do.const,
  );

test("nothing is finished before a program has worked", () => {
  expect(offered([])).toEqual(["write"]);
  expect(offered([{ do: "plan", text: "Count." }])).toEqual(["write"]);
  expect(offered([wrote("a.py", "")])).toEqual(["run"]);
  expect(offered([wrote("a.csv", "")])).toEqual(["write", "run"]);
  expect(offered([wrote("a.py", ""), ran(1)])).not.toContain("finish");
  expect(offered([wrote("a.py", ""), ran(0, "5")])).toContain("finish");
  expect(offered([wrote("a.py", ""), ran(0)])).not.toContain("finish");
  expect(offered([wrote("a.py", ""), ran(1), ran(1)])).toEqual(["write"]);
  expect(offered([wrote("a.py", ""), ran(0, "5"), wrote("a.py", "")])).not.toContain("finish");
});

test("the model sees each file as it is now, and what the last command printed", async () => {
  const steps = [wrote("a.py", "old"), ran(1, "Oh no"), wrote("a.py", "new"), ran(0, "It is 5")];
  expect(filesOf(steps)).toEqual(new Map([["a.py", "new"]]));
  let seen = "";
  await nextStep({ title: "Count", about: null, notes: [] }, "in weeks", steps, {
    write: (prompt) => {
      seen = prompt.at(-1)!.content;
      return Promise.resolve('{"do":"run","command":"ls","destructive":false}');
    },
    weigh: () => Promise.resolve({}),
  });
  expect(seen).toContain("What they want: in weeks");
  expect(seen).toContain("The file a.py:\nnew");
  expect(seen).not.toContain("old");
  expect(seen).toContain("It is 5");
});

test("code is taken out of the marks around it", () => {
  expect(withoutFence("Here it is:\n```python\na = 1\n\nprint(a)\n```\nEnjoy!")).toBe(
    "a = 1\n\nprint(a)\n",
  );
  expect(withoutFence("```\na = 1\nprint(a)")).toBe("a = 1\nprint(a)\n");
  expect(withoutFence("print(1)\n\n")).toBe("print(1)\n");
});

test("what was not printed is not told", async () => {
  const model = (yes: number) => ({
    write: () => Promise.reject(new Error("Not needed.")),
    weigh: () => Promise.resolve({ yes, no: 1 - yes }),
  });
  expect(await checkedResult("It is 5.", "5", model(0.9))).toBe("It is 5.");
  expect(await checkedResult("It is 6.", "5", model(0.1))).toBe("It printed: 5");
});

test("a long output keeps its start and its end", () => {
  const short = shortenMiddle(`start${"x".repeat(1000)}end`, 100);
  expect(short.length).toBeLessThanOrEqual(100);
  expect(short).toMatch(/^start.*left out here.*end$/s);
});
