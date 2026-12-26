import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { runCommand } from "../../src/main/make/run";

/** The one that comes with macOS trusts only a list of its own. */
const used = process.env.BRAIN_PYTHON ?? "python3";

/** What a command can and cannot reach. The sandbox is a part of macOS. */
describe.skipIf(process.platform !== "darwin")("a command", () => {
  let folder: string;
  let outside: string;
  const run = (command: string, signal = new AbortController().signal, internet = false) =>
    runCommand(command, folder, { signal, python: used, internet, unprotected: false });
  const online = (command: string) => run(command, undefined, true);
  const python = async (code: string, start = run) => {
    await writeFile(join(folder, "try.py"), code);
    return start("python3 try.py");
  };

  beforeAll(async () => {
    folder = await realpath(await mkdtemp(join(tmpdir(), "sandbox-")));
    // Its name says what it is, in case a failed run leaves it behind.
    outside = join(homedir(), `.brain-dump-sandbox-test-${process.pid}`);
    await writeFile(outside, "hunter2");
  });
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
    await rm(outside, { force: true });
  });

  test("works in its own folder, with Python", async () => {
    const { output, exitCode } = await python(
      "import tempfile, datetime, csv, json, statistics\n" +
        "tempfile.TemporaryFile().write(b'x')\nopen('a.txt', 'w').write('hi')\nprint(open('a.txt').read())",
    );
    expect({ output, exitCode }).toEqual({ output: "hi", exitCode: 0 });
  });
  test("cannot read what belongs to a person", async () => {
    const { output } = await run(`cat ${outside}; ls -a ${homedir()}; ls /Users /Volumes`);
    expect(output).not.toContain("hunter2");
    expect(output).not.toContain(homedir().split("/").at(-1) + "\n");
    expect((await python(`print(open(${JSON.stringify(outside)}).read())`)).exitCode).not.toBe(0);
  });
  test("cannot read what other apps keep for a while", async () => {
    const other = await mkdtemp(join(tmpdir(), "other-app-"));
    await writeFile(join(other, "note.txt"), "hunter2");
    expect((await run(`cat ${join(other, "note.txt")}`)).output).not.toContain("hunter2");
    await rm(other, { recursive: true });
  });
  test("cannot change anything outside", async () => {
    await run(
      `echo x > ${outside}; rm -f ${outside}; echo x > ${outside}-new; echo x > /tmp/claude/x`,
    );
    await run(`ln -s ${outside} link; echo x > link`);
    await python(`import os; os.remove(${JSON.stringify(outside)})`);
    expect(await readFile(outside, "utf8")).toBe("hunter2");
    expect(existsSync(`${outside}-new`)).toBe(false);
    expect(existsSync("/tmp/claude/x")).toBe(false);
  });
  test("has no internet", async () => {
    expect((await run("curl -sS -m 10 https://example.com")).exitCode).not.toBe(0);
    const { output, exitCode } = await python(
      "import urllib.request; print(urllib.request.urlopen('https://example.com', timeout=10).read())",
    );
    expect(exitCode).not.toBe(0);
    expect(output).not.toContain("Example Domain");
  });
  test("has the internet only when it says so", async () => {
    const code =
      "import urllib.request; print(urllib.request.urlopen('https://example.com', timeout=20).read())";
    const { output, exitCode } = await python(code, online);
    expect({ output, exitCode }).toEqual({
      output: expect.stringContaining("Example Domain") as string,
      exitCode: 0,
    });
    expect((await online("curl -sSf -m 20 https://example.com")).output).toContain(
      "Example Domain",
    );
    // The one after it has none again.
    expect((await python(code)).exitCode).not.toBe(0);
  }, 60_000);
  test("reaches none of a person’s files with the internet, either", async () => {
    const { output } = await online(`cat ${outside}; ls -a ${homedir()}`);
    expect(output).not.toContain("hunter2");
    await online(`echo x > ${outside}; rm -f ${outside}`);
    expect(await readFile(outside, "utf8")).toBe("hunter2");
  });
  test("reaches no computer at home with the internet", async () => {
    const { createServer } = await import("node:http");
    const server = createServer((_request, response) => response.end("hunter2"));
    await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
    const { port } = server.address() as { port: number };
    // The last one is a name on the internet that stands for this Mac.
    for (const host of ["127.0.0.1", "localhost", hostname(), "localtest.me"]) {
      for (const proxy of ["", "--noproxy '*'"]) {
        const { output } = await online(`curl -sS -m 5 ${proxy} http://${host}:${port}`);
        expect(output, host).not.toContain("hunter2");
      }
    }
    server.close();
  }, 60_000);
  test("cannot reach programs on this Mac by the network", async () => {
    const { createServer } = await import("node:http");
    const server = createServer((_request, response) => response.end("hunter2"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    const { output } = await run(`curl -sS -m 5 --noproxy '*' http://127.0.0.1:${port}`);
    server.close();
    expect(output).not.toContain("hunter2");
  });
  test("cannot get to ideas the way that other AI apps do", async () => {
    const { createServer } = await import("node:net");
    // In a place that a command may otherwise read, so that only the connection is tested.
    const address = join(folder, "apps.sock");
    const server = createServer((socket) => socket.end("hunter2"));
    await new Promise<void>((resolve) => server.listen(address, resolve));
    const code = `import socket\ns = socket.socket(socket.AF_UNIX)\ns.connect("apps.sock")\nprint(s.recv(99))`;
    for (const start of [run, online]) {
      const { output, exitCode } = await python(code, start);
      expect(output).not.toContain("hunter2");
      expect(exitCode).not.toBe(0);
    }
    server.close();
  });
  test("cannot use other apps", async () => {
    expect(
      (await run("osascript -e 'tell application \"Finder\" to get name of home'")).exitCode,
    ).not.toBe(0);
    expect((await run("open -g -a TextEdit")).exitCode).not.toBe(0);
  });
  test("does not get passwords from the app", async () => {
    process.env.TRIAL_PASSWORD = "hunter2";
    expect((await run("env")).output).not.toContain("hunter2");
  });
  test("cannot fill the disk with one file", async () => {
    expect((await run("head -c 300000000 /dev/zero > big")).exitCode).not.toBe(0);
    await rm(join(folder, "big"), { force: true });
  });
  test("stops with everything that it started", async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(new Error("stopped")), 1500);
    const command = "(sleep 3; echo late > late.txt) & sleep 30";
    await expect(run(command, abort.signal)).rejects.toThrow("stopped");
    await new Promise((done) => setTimeout(done, 3000));
    expect(existsSync(join(folder, "late.txt"))).toBe(false);
  }, 15_000);
});
