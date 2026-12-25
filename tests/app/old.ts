import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BrainStore } from "../../src/main/db";
import { seed } from "./sample";

const ANSWER = `## Two gardens meet

You have **two plans** that share the same *sun* [1, 2]:

1. **Tomatoes** on the balcony [1]
   - small ones first
   - six hours of sun
2. Soup from them [2]

- Look at \`rain\` too [7]
* 2 * 3 * 4 = 24

Is <b>this</b> **half`;

/** Fill the history with old dumps, one every six hours, and a question at the end. */
export function fill(dataFolder: string, dumps: number): void {
  seed(dataFolder);
  const file = join(dataFolder, "ideas.db");
  const store = new BrainStore(file);
  const [first, second] = store.getGraph(null).nodes;
  for (let index = 1; index <= dumps; index++) {
    const entry = store.addEntry("dump", null, `Old thought ${index}. ${"More of it. ".repeat(6)}`);
    store.saveEntry({ ...entry, status: "done", result: { added: 1, grown: 0, links: 0 } });
  }
  const question = store.addEntry("question", null, "What about gardens?");
  const found = [first!.id, second!.id];
  store.saveEntry({ ...question, status: "done", answer: ANSWER, found });
  store.close();
  const database = new DatabaseSync(file);
  database
    .prepare(
      `UPDATE entries SET created_at = ? -
         ((SELECT max(rowid) FROM entries) - rowid) * 6 * 3600 * 1000`,
    )
    .run(Date.now());
  database.close();
}
