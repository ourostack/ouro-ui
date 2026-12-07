import { spawnSync, type ChildProcess } from "node:child_process";

/** Tracks isolated workers and terminates their process trees on timeout or parent interruption. */
export function motionWorkers() {
  const active = new Set<ChildProcess>();
  const terminate = (child: ChildProcess) => {
    if (!child.pid) return;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { timeout: 3000, stdio: "ignore" });
      child.kill("SIGKILL");
    } else {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  };
  const cleanup = () => {
    for (const child of active) terminate(child);
    active.clear();
  };
  const signals: NodeJS.Signals[] = process.platform === "win32" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
  const handlers = signals.map((signal) => {
    const handler = () => {
      cleanup();
      process.exit(128 + ({ SIGINT: 2, SIGTERM: 15, SIGHUP: 1 } as Record<string, number>)[signal]!);
    };
    process.on(signal, handler);
    return { signal, handler };
  });
  process.on("exit", cleanup);
  return {
    track(child: ChildProcess) {
      active.add(child);
      child.once("exit", () => active.delete(child));
      child.once("error", () => active.delete(child));
    },
    terminate,
    close() {
      cleanup();
      process.off("exit", cleanup);
      for (const { signal, handler } of handlers) process.off(signal, handler);
    },
  };
}
