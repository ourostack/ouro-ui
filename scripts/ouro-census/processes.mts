// Starts the census child so that everything it starts can be stopped with it, on every system. Linux and macOS have
// process groups, but a process can leave its group, so `ps` finds those: by parent while the child lives, and by the
// run's own HOME after. Windows has no groups; there job.ps1 runs the child in a job object, which ends with it.
import { spawnSync, type ChildProcess } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PS_TIMEOUT_MS = 10_000;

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
  return {
    file: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(HERE, "job.ps1")],
    env: { ...env, OURO_CENSUS_NODE: node, OURO_CENSUS_ARGS: args.map(quoteWindowsArg).join(" ") },
    detached: false,
    started: "ax-census: starting the walkers\n",
  };
}

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It has already ended.
  }
}

/** The processes `ps` lists, each with its parent; `text` is its command and environment when `args` ask for them. */
function processes(args: string[]): { pid: number; parent: number; text: string }[] {
  const { stdout } = spawnSync("ps", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: PS_TIMEOUT_MS });
  return [...(stdout ?? "").matchAll(/^ *(\d+) +(\d+)(.*)$/gm)].map((m) => ({ pid: Number(m[1]), parent: Number(m[2]), text: m[3]! }));
}

function descendants(pid: number): number[] {
  const all = processes(["-A", "-o", "pid=,ppid="]);
  const found = [pid];
  for (const parent of found) found.push(...all.filter((p) => p.parent === parent).map((p) => p.pid));
  return found.slice(1);
}

/** Stop the child and everything it started. `home` is the run's own HOME, which what it starts inherits. */
export function stopWalkers(child: ChildProcess, home: string, platform: string = process.platform): void {
  // Ending the launcher closes the job, and Windows ends every process in it.
  if (platform === "win32") return void child.kill("SIGKILL");
  // Once the child has ended, another process may have its id.
  const started = child.exitCode === null && child.signalCode === null ? descendants(child.pid!) : [];
  kill(-child.pid!);
  started.forEach(kill);
  // What is left has lost its parent and its group. Look again after a kill: one may have started another meanwhile.
  for (let look = 0; look < 5; look++) {
    const left = processes(platform === "darwin" ? ["-A", "-E", "-ww", "-o", "pid=,ppid=,command="] : ["axeww", "-o", "pid=,ppid=,command="]).filter((p) => p.text.includes(`=${home}`));
    if (left.length === 0) return;
    left.forEach((p) => kill(p.pid));
  }
}
