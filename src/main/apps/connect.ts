import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { AppSetup } from "@shared/types";
import { TOOLS } from "./tools";

/** What another app has to run to reach this copy of Brain Dump. */
export interface Program {
  /** Electron's own, which acts as Node.js here, because many Macs have none. */
  node: string;
  script: string;
  address: string;
  version: string;
}

const NAME = "brain-dump";
const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

export function setupFor({ node, script, address, version }: Program): AppSetup {
  const args = [script, address, version];
  const env = { ELECTRON_RUN_AS_NODE: "1" };
  return {
    claudeCode: `claude mcp add --scope user --env ELECTRON_RUN_AS_NODE=1 -- ${NAME} ${[node, ...args].map(quoted).join(" ")}`,
    other: JSON.stringify({ mcpServers: { [NAME]: { command: node, args, env } } }, null, 2),
  };
}

/**
 * An extension for the Claude app, which shows what it is and asks before it
 * installs it. It brings the program along, and runs it with Claude's own Node.js.
 */
export async function makeExtension(
  { script, address, version }: Omit<Program, "node">,
  folder: string,
): Promise<string> {
  await mkdir(folder, { recursive: true });
  const parts = await mkdtemp(join(folder, "parts-"));
  try {
    const manifest = {
      manifest_version: "0.3",
      name: NAME,
      display_name: "Brain Dump",
      version,
      description: "Look up your ideas in Brain Dump. It reads them, and changes nothing.",
      author: { name: "Brain Dump" },
      server: {
        type: "node",
        entry_point: "server.mjs",
        mcp_config: { command: "node", args: ["${__dirname}/server.mjs", address, version] },
      },
      tools: Object.entries(TOOLS).map(([name, { description }]) => ({ name, description })),
      compatibility: { platforms: ["darwin"] },
    };
    await writeFile(join(parts, "manifest.json"), JSON.stringify(manifest, null, 2));
    await copyFile(script, join(parts, "server.mjs"));
    const file = join(folder, "Brain Dump.mcpb");
    await rm(file, { force: true });
    // Every Mac has it.
    await promisify(execFile)("zip", ["-q", file, "manifest.json", "server.mjs"], { cwd: parts });
    return file;
  } finally {
    await rm(parts, { recursive: true, force: true });
  }
}
