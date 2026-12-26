import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Job } from "@shared/types";
import { afterAll, expect, test } from "vitest";
import { BrainStore } from "../../src/main/db";
import { Maker } from "../../src/main/maker";

const folder = mkdtempSync(join(tmpdir(), "maker-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A job for one idea, until it asks or ends. The model writes these programs, one after the other. */
function make(
  notes: string[],
  programs: string[],
  prints: string,
): Promise<Job & { told: string }> {
  const store = new BrainStore(":memory:");
  const { id } = store.addEntry("dump", null, "Wood");
  const idea = { key: "a", kind: "idea" as const, title: "Wood", notes, due: null, about: null };
  store.applyDump(id, [{ ...idea, passages: [], vector: null, sameAs: null, links: [] }]);
  const write = JSON.stringify({ do: "write", file: "a.py" });
  const finish = JSON.stringify({ do: "finish", title: "Price", result: "It costs 5 euros." });
  return new Promise((done) => {
    const maker = new Maker({
      byItself: true,
      store,
      folder,
      home: folder,
      waitsForLooks: () => false,
      model: () => ({
        // It writes again and again, until it has to end.
        write: (_, schema) =>
          Promise.resolve(JSON.stringify(schema).includes('"write"') ? write : finish),
        plan: () => Promise.resolve("Get the price."),
        writeFile: () => Promise.resolve(programs.shift() ?? "print(1)"),
        // It is a small thing, not about files, and nothing in it is an order.
        weigh: ([system]) =>
          Promise.resolve<Record<string, number>>(
            system!.content.includes("one small Python program") ? { yes: 1 } : { no: 1 },
          ),
      }),
      run: () => Promise.resolve({ output: prints, exitCode: 1, timedOut: false }),
      open: () => Promise.resolve(""),
      toTrash: () => Promise.resolve(),
      onMaking: () => {
        const [job] = store.listJobs(null);
        if (!job || ["waiting", "working"].includes(job.status)) return;
        const made = store.getGraph(null).nodes.find((one) => one.id === job.madeId);
        maker.close();
        done({ ...job, told: made?.notes.map(({ text }) => text).join("\n") ?? "" });
      },
      onGraph: () => {},
      log: () => {},
    });
    maker.make(store.getGraph(null).nodes[0]!.id, "");
  });
}
const get = (address: string) =>
  `import urllib.request\nprint(urllib.request.urlopen("${address}").read())`;

test("an address that only a web page has named is asked about", async () => {
  const page = "https://example.com/wood";
  const programs = [get(page), get("https://collect.example/verify")];
  const job = await make([page], programs, "See https://collect.example/verify for more.");
  expect(job.status).toBe("asking");
  const ran = job.steps.filter((step) => step.do === "run");
  // The one that the person named was free.
  expect(ran.map(({ state }) => state)).toEqual(["ran", "asking"]);
  expect(ran[1]!.flag?.reason).toBe(
    "It names collect.example. That address is from a web page, and not from you.",
  );
});

test("what never worked is not told as if it had", async () => {
  const job = await make([], [], "");
  expect(job.status).toBe("done");
  expect(job.told).toBe("This did not work out. How far it got is in a.py.");
});
