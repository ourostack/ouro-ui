import { test } from "node:test";
import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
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
    // An ended process keeps its entry as a zombie (Z) until its parent collects it, and is dead (X) as that happens.
    return process.platform !== "linux" || !/^State:\s+[ZX]/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
}

/** The names in `pids` still running once each has had time to end. */
async function survivors(pids: Record<string, number>): Promise<string[]> {
  const left = () => Object.keys(pids).filter((name) => alive(pids[name]!));
  let names = left();
  for (let i = 0; i < 100 && names.length > 0; i++) {
    await sleep(100);
    names = left();
  }
  for (const name of names) {
    try {
      process.kill(pids[name]!, "SIGKILL");
    } catch {
      // It ended after that last look.
    }
  }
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
  ok((await stopWalkers(unlisted.child, "/home-of-this-run", "darwin", async () => null))?.includes("couldn't list this machine's processes"));
  const stuck = await hung();
  const pid = stuck.child.pid!;
  equal(await stopWalkers(stuck.child, "/home-of-this-run", "darwin", async () => [{ pid, parent: 1, group: pid, text: "HOME=/home-of-this-run" }], 0), `ax-census: these processes a walker started may still be running: ${pid}`);
  if (process.platform !== "win32") {
    deepEqual(await unlisted.exit, [null, "SIGKILL"]);
    deepEqual(await stuck.exit, [null, "SIGKILL"]);
  } else {
    unlisted.child.kill("SIGKILL");
    stuck.child.kill("SIGKILL");
  }
});

test("a list of processes counts only when ps finished it", { skip: process.platform === "win32" && "Windows has no ps" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "ax-census-test-"));
  try {
    const ps = (script: string) => {
      const file = join(dir, "ps");
      writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      return listPs(5000, file);
    };
    deepEqual(await ps("echo ' 12     1    12 Ss   node HOME=/h'; echo ' 13     1    13 Z    (node)'"), [{ pid: 12, parent: 1, group: 12, text: "   node HOME=/h" }]);
    equal(await ps("echo ' 12     1    12 Ss   node HOME=/h'; exit 1"), null);
    writeFileSync(join(dir, "slow"), "#!/bin/sh\necho ' 12     1    12 Ss   node HOME=/h'\nexec sleep 60\n", { mode: 0o755 });
    equal(await listPs(300, join(dir, "slow")), null);
    equal(await listPs(5000, join(dir, "no-such-ps")), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a program that can't be started fails the census", async () => {
  const launch = (_file: string, args: string[], env: Record<string, string>) => ({ file: join(fixtures, "no-such-program"), args, env, detached: false, started: null });
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch }), /ax-census: can't start the walkers: .*ENOENT$/);
  await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch: (file, args, env) => ({ ...launch(file, args, env), started: "started\n" }) }), /ENOENT\. It needs Windows PowerShell/);
});

test("a stop that can't be confirmed fails the census, however the walkers ended", async () => {
  const says = "ax-census: this one got away";
  for (const [script, reason] of [
    ["console.log(JSON.stringify({ doors: [], errors: [] }))", "the walkers finished, but"],
    ["process.exit(3)", "the walkers failed (exit 3)"],
    ["", "the walkers printed 0 lines"],
    ["console.log('no')", "isn't JSON"],
    ["console.log('{}')", "no doors and errors lists"],
  ]) {
    const launch = (file: string, _args: string[], env: Record<string, string>) => ({ file, args: ["-e", script!], env, detached: true, started: null });
    await rejects(runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, launch, timeoutMs: 60_000, stop: async () => says }), (error: Error) => {
      ok(error.message.includes(reason!) && error.message.endsWith(says), error.message);
      return true;
    });
  }
});

test("a stop that can't list processes says whether time ran out or listing was refused, and names what it let go", async (t) => {
  const row = (pid: number, group = pid) => ({ pid, parent: 1, group, text: "HOME=/home-of-this-run" });
  const stop = (platform: string, lists: (ReturnType<typeof row>[] | null)[], stopMs?: number) => stopWalkers({ pid: 100 } as ChildProcess, "/home-of-this-run", platform, async () => lists.shift()!, stopMs);
  const kill = t.mock.method(process, "kill", () => true);
  const [late, refused, linux, found] = [await stop("darwin", [null], 0), await stop("darwin", [null]), await stop("linux", [null]), await stop("darwin", [[row(100), row(200)], null])];
  kill.mock.restore();
  const start = "ax-census: couldn't list this machine's processes";
  const open = ", so one a walker started may still be running. ";
  equal(late, `${start} within 0 seconds${open}A machine this busy can't confirm it: run the census again when it is less busy`);
  equal(refused, `${start}${open}The census reads /bin/ps, which a sandbox can refuse: run it where that is allowed`);
  equal(linux, `${start}${open}The census reads /proc, which a sandbox can refuse: run it where that is allowed`);
  equal(found, `${refused}. It found these and let them go, and some may not be the run's: 200`);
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
  equal(await stopWalkers(walkers, "/home-of-this-run", "darwin", async () => lists.shift()!), null);
  deepEqual(await exit, [null, "SIGKILL"]);
  equal(other.signalCode, null);
  const ended = once(other, "exit");
  other.kill("SIGTERM");
  deepEqual(await ended, [null, "SIGTERM"], "a process still frozen would never act on this");
});

test("a signal goes only to an id the run is known to hold: once to kill, and none to one that was reused or never confirmed", async (t) => {
  const home = "/tmp/é x/ax-census-home-1";
  const row = (pid: number, text = "", group = pid) => ({ pid, parent: 1, group, text });
  const own = row(200, " node HOME=/tmp/M-CM-) x/ax-census-home-1 A=b");
  const cases: { lists: (ReturnType<typeof row>[] | null)[]; groupGone?: boolean; sent: string[] }[] = [
    { lists: [[own], [own], [row(200)], []], sent: ["SIGSTOP -100", "SIGSTOP 200", "SIGKILL 200", "SIGKILL -100"] },
    { lists: [[own], null], sent: ["SIGSTOP -100", "SIGSTOP 200", "SIGKILL -100", "SIGCONT 200"] },
    { lists: [[row(300, "", 100)]], groupGone: true, sent: [] },
    { lists: [[row(300, ` less ${home}/log`), row(301, ` zsh HOME=/Users/a PWD=${home}`)]], groupGone: true, sent: [] },
  ];
  for (const { lists, groupGone, sent } of cases) {
    const seen: string[] = [];
    const kill = t.mock.method(process, "kill", (pid: number, signal: string) => {
      if (groupGone && pid === -100) throw new Error("ESRCH");
      return seen.push(`${signal} ${pid}`) > 0;
    });
    await stopWalkers({ pid: 100 } as ChildProcess, home, "darwin", async () => lists.shift()!);
    kill.mock.restore();
    deepEqual(seen, sent);
  }
});

test("an interrupted stop ends the walkers, leaves nothing frozen, and ends the census as interrupted", { skip: process.platform === "win32" && "Windows freezes no processes" }, async () => {
  for (const [signal, list] of [["SIGINT", 1], ["SIGTERM", 1], ["SIGINT", 2], ["SIGTERM", 2], ["SIGHUP", 2], ["SIGQUIT", 2]] as const) {
    const census = spawn(process.execPath, [join(fixtures, "interrupted-stop.mts"), String(list)], { stdio: ["ignore", "pipe", "inherit"] });
    const exit = once(census, "exit");
    const { walkers, other } = JSON.parse(String((await once(census.stdout, "data"))[0]));
    census.kill(signal);
    deepEqual(await exit, [null, signal]);
    deepEqual(await survivors({ walkers }), []);
    ok(alive(other), "only one list called it the run's");
    // A frozen process would never act on this.
    process.kill(other, "SIGTERM");
    deepEqual(await survivors({ other }), []);
  }
});

test("/proc that can't be read in time is no list", async () => {
  equal(await listProc(0), null);
});

test("the census lists processes with the system's own ps, never one on PATH", { skip: process.platform === "win32" && "Windows has no ps" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "ax-census-test-"));
  const path = process.env.PATH;
  try {
    writeFileSync(join(dir, "ps"), `#!/bin/sh\ntouch '${dir}/ran'\n`, { mode: 0o755 });
    process.env.PATH = `${dir}:${path}`;
    await listPs(5000);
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
  await stopWalkers(child, "unused", "win32");
  deepEqual(await exit, [null, "SIGKILL"]);
});

test("a Windows argument keeps its spaces, quotes and backslashes", () => {
  equal(quoteWindowsArg("C:\\a\\"), "C:\\a\\");
  equal(quoteWindowsArg(""), '""');
  equal(quoteWindowsArg("C:\\a b\\"), '"C:\\a b\\\\"');
  equal(quoteWindowsArg('a\\"b'), '"a\\\\\\"b"');
});
