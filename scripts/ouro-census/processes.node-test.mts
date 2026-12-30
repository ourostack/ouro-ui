import { test } from "node:test";
import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runWalkers } from "./census.mts";
import { launchWalkers, quoteWindowsArg, stopWalkers } from "./processes.mts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  // A container whose first process reaps nothing keeps an ended process's entry, as a zombie.
  return process.platform !== "linux" || !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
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

test("a hung walker is stopped with everything it started, whatever group, parent or environment that has", async () => {
  const { error, pids } = await leftovers("hangs.json");
  ok(error?.message.includes("didn't finish within 8 seconds"), String(error));
  deepEqual(Object.keys(pids), ["child", "group", "ownGroup", "orphan", "ownEnvironment"]);
  deepEqual(await survivors(pids), []);
});

test("nothing a walker started outlives a census that finished", async () => {
  const { error, pids } = await leftovers("finishes.json");
  equal(error, null);
  deepEqual(Object.keys(pids), ["child", "group", "ownGroup", "orphan"]);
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

test("a program that can't be started fails the census", async () => {
  const launch = (_file: string, args: string[], env: Record<string, string>) => ({ file: join(fixtures, "no-such-program"), args, env, detached: false, started: null });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch }), /ax-census: can't start the walkers: .*ENOENT/);
});

test("on Windows the walkers run through job.ps1, with their arguments quoted for Windows, and end with it", async () => {
  const launch = launchWalkers("C:\\Program Files\\node.exe", ["--import", "a b.mjs", '[{"specs":["x"]}]'], { HOME: "h" }, "win32");
  ok(launch.file.endsWith("powershell.exe"), launch.file);
  equal(launch.args.at(-1), join(here, "job.ps1"));
  ok(readFileSync(join(here, "job.ps1"), "utf8").includes(`Write("${launch.started!.trimEnd()}\`n")`), "job.ps1 writes the line the census waits for");
  deepEqual(launch.env, { HOME: "h", OURO_CENSUS_NODE: "C:\\Program Files\\node.exe", OURO_CENSUS_ARGS: '--import "a b.mjs" "[{\\"specs\\":[\\"x\\"]}]"' });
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
