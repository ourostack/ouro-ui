import { spawnSync, type ChildProcess } from "node:child_process";

/** Runs passes in the order given, at most `size` at once. `grow` adds a slot, which takes the next waiting pass at once. */
export function passSlots(size: number) {
  const waiting: (() => Promise<void>)[] = [];
  let running = 0;
  const fill = () => {
    while (running < size && waiting.length > 0) {
      running++;
      void waiting.shift()!().finally(() => {
        running--;
        fill();
      });
    }
  };
  return {
    grow() {
      size++;
      fill();
    },
    run<T>(pass: () => Promise<T>) {
      return new Promise<T>((resolve, reject) => {
        waiting.push(() => pass().then(resolve, reject));
        fill();
      });
    },
  };
}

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
