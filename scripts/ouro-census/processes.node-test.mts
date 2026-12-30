import { test } from "node:test";
import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runWalkers } from "./census.mts";
import { launchWalkers, listProc, listPs, quoteWindowsArg, stopWalkers } from "./processes.mts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    // A container whose first process reaps nothing keeps an ended process's entry, as a zombie.
    return process.platform !== "linux" || !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
}

/** The names in `pids` still running once each has had time to end. */
async function survivors(pids: Record<string, number>): Promise<string[]> {
  const left = () => Object.keys(pids).filter((name) => alive(pids[name]!));
  for (let i = 0; i < 100 && left().length > 0; i++) await sleep(100);
  const names = left();
  for (const name of names) process.kill(pids[name]!, "SIGKILL");
  return names;
}

/** Run child-leftovers.mts under a config of this name and return how the census ended and what the child started. */
async function leftovers(name: "hangs.json" | "finishes.json"): Promise<{ error: Error | null; pids: Record<string, number> }> {
  const dir = mkdtempSync(join(tmpdir(), "ax-census-test-"));
  try {
    copyFileSync(join(fixtures, "config-fixture.json"), join(dir, name));
    const error = await runWalkers({ config: join(dir, name), root: here, childScript: join(fixtures, "child-leftovers.mts"), timeoutMs: name === "hangs.json" ? 8000 : 30_000 }).then(
      () => null,
      (e: Error) => e,
    );
    return { error, pids: JSON.parse(readFileSync(join(dir, "pids.json"), "utf8")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a hung walker is stopped with what it started: in its group or its own, with its parent gone, or with no environment", async () => {
  const { error, pids } = await leftovers("hangs.json");
  ok(error?.message.includes("didn't finish within 8 seconds"), String(error));
  deepEqual(Object.keys(pids), ["child", "group", "ownGroup", "orphan", "ownEnvironment", "startedByOrphan"]);
  deepEqual(await survivors(pids), []);
});

test("a census that finished stops what a walker left running, in the same places, and passes only once that is confirmed", async () => {
  const { error, pids } = await leftovers("finishes.json");
  equal(error, null);
  deepEqual(Object.keys(pids), ["child", "group", "ownGroup", "orphan", "ownEnvironment", "startedByOrphan"]);
  deepEqual(await survivors(pids), []);
});

test("a launcher that never starts the walkers is stopped, and the failure names it", async () => {
  const launch = (file: string, _args: string[], env: Record<string, string>) => ({ file, args: ["-e", 'process.stderr.write("still compiling\\n"); setInterval(() => {}, 1000)'], env, detached: true, started: "started\n" });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch, startMs: 3000 }), (error: Error) => {
    ok(error.message.includes(`${process.execPath} didn't start the walkers within 3 seconds`), error.message);
    return true;
  });
});

test("the walkers' time starts when the launcher starts them, and its line stays out of their stderr", async () => {
  const launch = (file: string, _args: string[], env: Record<string, string>) => ({ file, args: ["-e", 'process.stderr.write("started\\nax-census: start slow\\n"); setInterval(() => {}, 1000)'], env, detached: true, started: "started\n" });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch, startMs: 60_000, timeoutMs: 500 }), (error: Error) => {
    ok(error.message.includes("didn't finish within 0.5 seconds (slow was running)"), error.message);
    ok(!error.message.includes("started\n"), error.message);
    return true;
  });
});

test("a launcher that ends without starting the walkers fails the census, and the failure says what it needs", async () => {
  const launch = (file: string, _args: string[], env: Record<string, string>) => ({ file, args: ["-e", 'console.error("language mode"); process.exit(1)'], env, detached: true, started: "started\n" });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch }), /couldn't start the walkers \(exit 1\)\. It needs Windows PowerShell[^]*language mode/);
});

test("a stop that can't be confirmed says so, and stops the child all the same", async () => {
  const hung = async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
    await once(child, "spawn");
    return { child, exit: once(child, "exit") };
  };
  const unlisted = await hung();
  ok(stopWalkers(unlisted.child, "/home-of-this-run", "darwin", () => null)?.includes("can't list this machine's processes"));
  const stuck = await hung();
  const pid = stuck.child.pid!;
  equal(stopWalkers(stuck.child, "/home-of-this-run", "darwin", () => [{ pid, parent: 1, group: pid, text: "HOME=/home-of-this-run" }], 0), `ax-census: these processes a walker started are still running: ${pid}`);
  if (process.platform !== "win32") {
    deepEqual(await unlisted.exit, [null, "SIGKILL"]);
    deepEqual(await stuck.exit, [null, "SIGKILL"]);
  } else {
    unlisted.child.kill("SIGKILL");
    stuck.child.kill("SIGKILL");
  }
});

test("a list of processes counts only when ps finished it", { skip: process.platform === "win32" && "Windows has no ps" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ax-census-test-"));
  try {
    const ps = (script: string) => {
      const file = join(dir, "ps");
      writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      return listPs(5000, file);
    };
    deepEqual(ps("echo ' 12     1    12 Ss   node HOME=/h'; echo ' 13     1    13 Z    (node)'"), [{ pid: 12, parent: 1, group: 12, text: "   node HOME=/h" }]);
    equal(ps("echo ' 12     1    12 Ss   node HOME=/h'; exit 1"), null);
    writeFileSync(join(dir, "slow"), "#!/bin/sh\necho ' 12     1    12 Ss   node HOME=/h'\nexec sleep 60\n", { mode: 0o755 });
    equal(listPs(300, join(dir, "slow")), null);
    equal(listPs(5000, join(dir, "no-such-ps")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a program that can't be started fails the census", async () => {
  const launch = (_file: string, args: string[], env: Record<string, string>) => ({ file: join(fixtures, "no-such-program"), args, env, detached: false, started: null });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch }), /ax-census: can't start the walkers: .*ENOENT$/);
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch: (...a) => ({ ...launch(...a), started: "started\n" }) }), /ENOENT\. It needs Windows PowerShell/);
});

test("a stop that can't be confirmed fails the census, however the walkers ended", async () => {
  const says = "ax-census: this one got away";
  for (const [script, reason] of [
    ["console.log(JSON.stringify({ doors: [], errors: [] }))", "ax-census: this one"],
    ["process.exit(3)", "the walkers failed (exit 3)"],
    ["", "the walkers printed 0 lines"],
    ["console.log('no')", "isn't JSON"],
    ["console.log('{}')", "no doors and errors lists"],
  ]) {
    const launch = (file: string, _args: string[], env: Record<string, string>) => ({ file, args: ["-e", script!], env, detached: true, started: null });
    await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch, timeoutMs: 60_000, stop: () => says }), (error: Error) => {
      ok(error.message.includes(reason!) && error.message.endsWith(says), error.message);
      return true;
    });
  }
});

test("a process that has taken a listed one's id is let go, not killed", { skip: process.platform === "win32" && "Windows lists no processes" }, async () => {
  const start = async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
    await once(child, "spawn");
    return child;
  };
  const [walkers, other] = [await start(), await start()];
  const exit = once(walkers, "exit");
  const row = (pid: number, text: string) => ({ pid, parent: 1, group: pid, text });
  const lists = [[row(walkers.pid!, ""), row(other.pid!, "HOME=/home-of-this-run")], [row(walkers.pid!, ""), row(other.pid!, "")], [row(other.pid!, "")]];
  equal(stopWalkers(walkers, "/home-of-this-run", "darwin", () => lists.shift()!), null);
  deepEqual(await exit, [null, "SIGKILL"]);
  equal(other.signalCode, null);
  const ended = once(other, "exit");
  other.kill("SIGTERM");
  deepEqual(await ended, [null, "SIGTERM"], "a process still frozen would never act on this");
});

test("/proc that can't be read in time is no list", () => {
  equal(listProc(0), null);
});

test("the census lists processes with the system's own ps, never one on PATH", { skip: process.platform === "win32" && "Windows has no ps" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ax-census-test-"));
  const path = process.env.PATH;
  try {
    writeFileSync(join(dir, "ps"), `#!/bin/sh\ntouch '${dir}/ran'\n`, { mode: 0o755 });
    process.env.PATH = `${dir}:${path}`;
    listPs(5000);
    ok(!existsSync(join(dir, "ran")));
  } finally {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("on Windows the walkers run through job.ps1, with their arguments quoted for Windows, and end with it", async () => {
  const launch = launchWalkers("C:\\Program Files\\node.exe", ["--import", "a b.mjs", '[{"specs":["x"]}]'], { HOME: "h" }, "win32");
  ok(launch.file.endsWith("powershell.exe"), launch.file);
  ok(!launch.args.includes("-File"), "a machine that runs only signed script files would refuse it");
  ok(readFileSync(join(here, "job.ps1"), "utf8").includes(`Write("${launch.started!.trimEnd()}\`n")`), "job.ps1 writes the line the census waits for");
  deepEqual(launch.env, { HOME: "h", OURO_CENSUS_JOB: join(here, "job.ps1"), OURO_CENSUS_NODE: "C:\\Program Files\\node.exe", OURO_CENSUS_ARGS: '--import "a b.mjs" "[{\\"specs\\":[\\"x\\"]}]"' });
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const exit = once(child, "exit");
  stopWalkers(child, "unused", "win32");
  deepEqual(await exit, [null, "SIGKILL"]);
});

test("a Windows argument keeps its spaces, quotes and backslashes", () => {
  equal(quoteWindowsArg("C:\\a\\"), "C:\\a\\");
  equal(quoteWindowsArg(""), '""');
  equal(quoteWindowsArg("C:\\a b\\"), '"C:\\a b\\\\"');
  equal(quoteWindowsArg('a\\"b'), '"a\\\\\\"b"');
});
