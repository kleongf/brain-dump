import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { X509Certificate } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates } from "node:tls";
import { promisify } from "node:util";
import stripAnsi from "strip-ansi";

const TIME_LIMIT_MS = 60_000;
/** What is kept of the output. The model gets far less. */
const MAX_OUTPUT_LENGTH = 20_000;
/** The largest file that a command may write, in the shell's blocks of 1 KB. */
const MAX_FILE_BLOCKS = 100_000;

export interface Ran {
  output: string;
  /** Null if it was stopped. */
  exitCode: number | null;
  timedOut: boolean;
}

export interface RunOptions {
  signal: AbortSignal;
  /** The Python that came with the app, because many Macs have none. */
  python: string;
  /** Otherwise, it reaches nothing outside of its folder. */
  internet: boolean;
  /** Only tests, on a computer that is no Mac, run commands without limits. */
  unprotected: boolean;
}

/**
 * Whom to trust on the internet. The list that comes with macOS lacks some that
 * real websites use, and curl gives up on a list that has one of them twice.
 */
let trusted: string | null = null;
function certificatesOf(): string {
  if (trusted) return trusted;
  const all = (["bundled", "system"] as const).flatMap(getCACertificates);
  const each = new Map(all.map((one) => [new X509Certificate(one).fingerprint256, one]));
  return (trusted = [...each.values()].join("\n"));
}

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** Where a Python really is. The app's own is only a link to it. */
async function findPython(python: string): Promise<{ program: string; home: string }> {
  const script = "import sys; print(sys._base_executable); print(sys.base_prefix)";
  const { stdout } = await promisify(execFile)(python, ["-c", script]);
  const [program, home] = stdout.trim().split("\n") as [string, string];
  return { program: await realpath(program), home: await realpath(home) };
}

const pythons = new Map<string, ReturnType<typeof findPython>>();
let started: Promise<unknown> | null = null;
/** How many commands run now that may use the internet, and how many that may not. */
const running = { online: 0, offline: 0 };

/** Printers, routers, and other computers at home are not the internet. */
const AT_HOME = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"];

/** Asked for each connection. It does not say which command wants it. */
const mayConnect = ({ host, port }: { host: string; port?: number }): Promise<boolean> =>
  Promise.resolve(
    running.online > 0 &&
      running.offline === 0 &&
      (port === 443 || port === 80) &&
      // A name on the internet, and neither an address nor a computer nearby.
      /\.[a-z][a-z0-9-]+$/i.test(host) &&
      !/\.(local|localhost|internal|home|lan|arpa)$/i.test(host),
  );

/**
 * What a command may touch. It sees no files of any person on this Mac, and
 * writes only in its own folder. The internet goes through "mayConnect".
 */
async function protect(command: string, readable: string[], writable: string[]): Promise<string> {
  // Only loaded when it is needed, because most days it is not.
  const { SandboxManager } = await import("@anthropic-ai/sandbox-runtime");
  const people = ["/Users", "/Volumes", "/private/var/folders"];
  const filesystem = {
    denyRead: people,
    allowRead: readable,
    allowWrite: writable,
    denyWrite: ["/tmp/claude", "/private/tmp/claude"],
  };
  started ??= SandboxManager.initialize(
    {
      network: { allowedDomains: [], deniedDomains: [], deniedResolvedAddresses: AT_HOME },
      filesystem: { ...filesystem, allowRead: [], allowWrite: [] },
    },
    mayConnect,
  );
  await started;
  return SandboxManager.wrapWithSandbox(command, "/bin/bash", { filesystem }, undefined, {
    commandId: randomBytes(16).toString("base64url"),
    commandText: command,
  });
}

/** Run a command in a folder that is only for it. */
export async function runCommand(
  command: string,
  folder: string,
  { signal, python, internet, unprotected }: RunOptions,
): Promise<Ran> {
  signal.throwIfAborted();
  if (!pythons.has(python)) pythons.set(python, findPython(python));
  const { program, home } = await pythons.get(python)!;
  const own = await realpath(folder);
  // For what the command only needs while it runs, and for the name "python3".
  const beside = await realpath(await mkdtemp(join(tmpdir(), "brain-dump-")));
  const kind = internet ? "online" : "offline";
  running[kind]++;
  try {
    const programs = join(beside, "bin");
    const temporary = join(beside, "tmp");
    await Promise.all([mkdir(programs), mkdir(temporary)]);
    await symlink(program, join(programs, "python3"));
    await symlink(program, join(programs, "python"));
    const certificates = join(beside, "certificates.pem");
    if (internet) await writeFile(certificates, certificatesOf());
    const line = `export TMPDIR=${quoted(temporary)}; ulimit -f ${MAX_FILE_BLOCKS}; ${command}`;
    const whole = unprotected
      ? line
      : await protect(line, [own, beside, home, program], [own, temporary]);
    // Nothing from the app's own environment, which may hold passwords.
    const env = {
      PATH: `${programs}:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin`,
      HOME: own,
      LANG: "en_US.UTF-8",
      NO_COLOR: "1",
      PYTHONUNBUFFERED: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      ...(internet && { SSL_CERT_FILE: certificates, CURL_CA_BUNDLE: certificates }),
    };
    return await start(whole, own, env, signal);
  } finally {
    running[kind]--;
    await rm(beside, { recursive: true, force: true });
  }
}

function start(
  command: string,
  folder: string,
  env: Record<string, string>,
  signal: AbortSignal,
): Promise<Ran> {
  return new Promise((resolve, reject) => {
    // Its own group, so that everything it starts can be stopped with it.
    const child = spawn("/bin/bash", ["-c", command], {
      cwd: folder,
      detached: true,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let timedOut = false;
    const stop = () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // It has already ended.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, TIME_LIMIT_MS);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (data: string) => {
        output = shortenMiddle(output + data, MAX_OUTPUT_LENGTH);
      });
    }
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    };
    child.on("error", (error) => {
      end();
      reject(error);
    });
    // What it left running in the background would keep its output open.
    child.on("exit", stop);
    child.on("close", (exitCode) => {
      end();
      if (signal.aborted) reject(signal.reason as Error);
      else resolve({ output: stripAnsi(output).trimEnd(), exitCode, timedOut });
    });
  });
}

const LEFT_OUT = "\n[Some of it is left out here.]\n";

/** The start says what it is, and the end how it went. */
export function shortenMiddle(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const half = Math.floor((limit - LEFT_OUT.length) / 2);
  return text.slice(0, half) + LEFT_OUT + text.slice(-half);
}

/** What the model and the user are told about how a command ended. */
export function endOf({ exitCode, timedOut }: Pick<Ran, "exitCode" | "timedOut">): string {
  if (timedOut) return `Stopped after ${TIME_LIMIT_MS / 1000} seconds`;
  if (exitCode === 0) return "Worked";
  return exitCode === null ? "Stopped" : `Failed (exit code ${exitCode})`;
}
