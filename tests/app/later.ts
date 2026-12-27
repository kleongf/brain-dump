import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Everything in a data folder happened this much longer ago. The app may be open. */
export function later(dataFolder: string, { days = 0, hours = 0 }): void {
  const database = new DatabaseSync(join(dataFolder, "ideas.db"), { timeout: 5000 });
  const by = Math.round((days * 24 + hours) * 3600 * 1000);
  const columns = {
    spaces: ["created_at"],
    entries: ["created_at"],
    nodes: ["created_at", "updated_at"],
    looks: ["created_at"],
    findings: ["created_at"],
    jobs: ["created_at"],
    visit: ["began_at", "since", "left_at"],
    brought_back: ["at"],
  };
  for (const [table, names] of Object.entries(columns)) {
    const changes = names.map((name) => `${name} = ${name} - ${by}`).join(", ");
    database.exec(`UPDATE ${table} SET ${changes}`);
  }
  database.close();
}
