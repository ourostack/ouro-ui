// Starts the census child so that everything it starts can be stopped with it, on every system. Linux and macOS have
// process groups, but a process can leave its group, so the system's list of processes finds those by their parent and by
// the run's own HOME. Windows has no groups; there job.ps1 runs the child in a job object, which ends with it.
import { spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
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
  /** Its process group. */
  group: number;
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

/** Every process in /proc that hasn't ended, or null when they can't all be read in time. */
export function listProc(ms: number): Listed[] | null {
  const until = Date.now() + ms;
  try {
    return readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name))
      .flatMap((pid) => {
        if (Date.now() >= until) throw new Error("out of time");
        const stat = /.*\) ([^Z]) (\d+) (\d+)/s.exec(readProc(pid, "stat"));
        return stat ? [{ pid: Number(pid), parent: Number(stat[2]), group: Number(stat[3]), text: readProc(pid, "environ") }] : [];
      });
  } catch {
    return null;
  }
}

/** Every process `ps` lists that hasn't ended, or null when it didn't list them all in time: a row cut short can name another process. It is the system's own `ps`, without the census's environment, so nothing on PATH runs with a person's credentials. */
export function listPs(ms: number, ps = "/bin/ps"): Listed[] | null {
  const { status, stdout } = spawnSync(ps, ["-A", "-E", "-ww", "-o", "pid=,ppid=,pgid=,stat=,command="], { env: {}, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: ms, killSignal: "SIGKILL" });
  if (status !== 0) return null;
  return [...stdout.matchAll(/^ *(\d+) +(\d+) +(\d+) +([^Z\s]\S*)(.*)$/gm)].map((m) => ({ pid: Number(m[1]), parent: Number(m[2]), group: Number(m[3]), text: m[5]! }));
}

/** Whether the signal was sent. It isn't when the process has ended, or is another user's. */
function send(pid: number, signal: NodeJS.Signals): boolean {
  try {
    return process.kill(pid, signal);
  } catch {
    return false;
  }
}

/**
 * Stop the child and everything it started, and return what to tell the reader when that can't be confirmed. `home` is
 * the run's own HOME, which what it starts inherits (guard.mjs adds it where a walker clears the environment).
 *
 * Each process is frozen before any is killed: a frozen one starts nothing, keeps its children findable by their parent,
 * and keeps its id. One is killed only when a second list still says it is the run's, since an id in an old list may by
 * then be another process's.
 */
export function stopWalkers(child: ChildProcess, home: string, platform: string = process.platform, list: (ms: number) => Listed[] | null = platform === "linux" ? listProc : listPs, stopMs = STOP_MS): string | null {
  // Ending the launcher closes the job, and Windows ends every process in it.
  if (platform === "win32") {
    child.kill("SIGKILL");
    return null;
  }
  const until = Date.now() + stopMs;
  // The folder's own name, since `ps` rewrites the letters of a path that aren't ASCII.
  const mark = basename(home);
  // An empty group's id can go to another process, so it counts only while it has someone to freeze.
  const group = send(-child.pid!, "SIGSTOP") ? child.pid! : null;
  const frozen = new Set<number>();
  const killed = new Set<number>();
  const killAll = () => {
    // The last found first: a parent's end can wake a frozen child.
    for (const pid of [...frozen].reverse()) {
      send(pid, "SIGKILL");
      killed.add(pid);
    }
    if (group !== null) send(-group, "SIGKILL");
  };
  for (;;) {
    const all = list(Math.max(1, until - Date.now()));
    if (all === null) {
      killAll();
      return "ax-census: can't list this machine's processes, so one a walker started may still be running";
    }
    const ours = new Set(all.filter((p) => p.group === group || p.text.includes(mark)).map((p) => p.pid));
    // A set's loop also visits what is added during it, so this reaches every depth.
    for (const parent of ours) for (const p of all) if (p.parent === parent) ours.add(p.pid);
    const fresh = [...ours].filter((pid) => !frozen.has(pid));
    for (const pid of fresh) {
      send(pid, "SIGSTOP");
      frozen.add(pid);
    }
    if (fresh.length === 0) {
      for (const pid of frozen) {
        if (ours.has(pid) || killed.has(pid)) continue;
        send(pid, "SIGCONT");
        frozen.delete(pid);
      }
      killAll();
    }
    const left = all.filter((p) => frozen.has(p.pid)).map((p) => p.pid);
    if (left.length === 0) return null;
    if (Date.now() >= until) {
      killAll();
      return `ax-census: these processes a walker started are still running: ${left.join(", ")}`;
    }
    if (fresh.length === 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
}
