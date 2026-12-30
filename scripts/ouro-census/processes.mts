// Starts the census child so that everything it starts can be stopped with it, on every system. Linux and macOS have
// process groups, but a process can leave its group, so the system's list of processes finds those: by parent while the
// child lives, and by the run's own HOME after. Windows has no groups; there job.ps1 runs the child in a job object,
// which ends with it.
import { spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
/** How long finding and stopping what the child started may take. */
const STOP_MS = 30_000;

export interface Launch {
  file: string;
  args: string[];
  env: Record<string, string>;
  /** Its own process group, which only Linux and macOS have. */
  detached: boolean;
  /** The line the launcher writes to stderr as it starts the child, or null when `file` is the child itself. */
  started: string | null;
}

/** One argument as Windows programs split their command line: quoted, with the backslashes before a quote doubled. */
export function quoteWindowsArg(arg: string): string {
  if (/^[^\s"]+$/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
}

/** How to start `node <args>` so `stopWalkers` can end it and all it started. */
export function launchWalkers(node: string, args: string[], env: Record<string, string>, platform: string = process.platform): Launch {
  if (platform !== "win32") return { file: node, args, env, detached: true, started: null };
  // Read as text, because a machine's policy can refuse to run a script file that isn't signed.
  return {
    file: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "& ([ScriptBlock]::Create([IO.File]::ReadAllText($env:OURO_CENSUS_JOB)))"],
    env: { ...env, OURO_CENSUS_JOB: join(HERE, "job.ps1"), OURO_CENSUS_NODE: node, OURO_CENSUS_ARGS: args.map(quoteWindowsArg).join(" ") },
    detached: false,
    started: "ax-census: starting the walkers\n",
  };
}

export interface Listed {
  pid: number;
  parent: number;
  /** Its environment, and on macOS its command before that. */
  text: string;
}

function readProc(pid: string, file: string): string {
  try {
    return readFileSync(`/proc/${pid}/${file}`, "utf8");
  } catch {
    // It has ended, or it is another user's.
    return "";
  }
}

function listProc(): Listed[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map((pid) => ({ pid: Number(pid), parent: Number(/.*\) \S (\d+)/s.exec(readProc(pid, "stat"))?.[1] ?? 0), text: readProc(pid, "environ") }));
}

/** Every process `ps` lists, or null when it didn't list them all in time: a row cut short can name another process. It is the system's own `ps`, without the census's environment, so nothing on PATH runs with a person's credentials. */
export function listPs(ms: number, ps = "/bin/ps"): Listed[] | null {
  const { status, stdout } = spawnSync(ps, ["-A", "-E", "-ww", "-o", "pid=,ppid=,command="], { env: {}, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: ms, killSignal: "SIGKILL" });
  if (status !== 0) return null;
  return [...stdout.matchAll(/^ *(\d+) +(\d+)(.*)$/gm)].map((m) => ({ pid: Number(m[1]), parent: Number(m[2]), text: m[3]! }));
}

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It has already ended.
  }
}

/**
 * Stop the child and everything it started, and return what to tell the reader when that can't be confirmed. `home` is
 * the run's own HOME, which what it starts inherits (guard.mjs adds it where a walker clears the environment).
 */
export function stopWalkers(child: ChildProcess, home: string, platform: string = process.platform, list: (ms: number) => Listed[] | null = platform === "linux" ? listProc : listPs, stopMs = STOP_MS): string | null {
  // Ending the launcher closes the job, and Windows ends every process in it.
  if (platform === "win32") {
    child.kill("SIGKILL");
    return null;
  }
  const until = Date.now() + stopMs;
  const left = () => list(Math.max(1, until - Date.now()));
  let all = left();
  // Once the child has ended, another process may have its id.
  const started = child.exitCode === null && child.signalCode === null ? [child.pid!] : [];
  for (const parent of started) started.push(...(all ?? []).filter((p) => p.parent === parent).map((p) => p.pid));
  kill(-child.pid!);
  started.forEach(kill);
  // What has lost its parent and its group still has the run's HOME. Look until none is left: one may start another before it ends.
  for (;;) {
    if (all === null) return "ax-census: can't list this machine's processes, so one a walker started may still be running";
    const found = all.filter((p) => p.text.includes(`=${home}`));
    if (found.length === 0) return null;
    found.forEach((p) => kill(p.pid));
    if (Date.now() >= until) return `ax-census: these processes a walker started are still running: ${found.map((p) => p.pid).join(", ")}`;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    all = left();
  }
}
