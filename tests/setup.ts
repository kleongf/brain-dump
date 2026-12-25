import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const folder = "node_modules/electron";
const install = () => execFileSync("node", [join(folder, "install.js")], { stdio: "inherit" });

/**
 * Electron unpacks itself when it is first used. Two tests that start at once
 * would do it both, and leave it cut short, so it is done here before them.
 */
export default function setup(): void {
  install();
  try {
    const program = join(folder, "dist", readFileSync(join(folder, "path.txt"), "utf8"));
    execFileSync(program, ["--version"], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: "ignore",
    });
  } catch {
    // Left cut short by something else. Only a new copy helps.
    rmSync(join(folder, "dist"), { recursive: true, force: true });
    rmSync(join(folder, "path.txt"), { force: true });
    install();
  }
}
