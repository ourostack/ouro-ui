import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

// A process stopped while it writes its V8 coverage leaves an empty file, and node --test then reports no coverage at all.
// node --test passes --import on to each test file's process, so with this each one clears away, as it exits, the empty
// files whose writer has gone. What such a process covered is lost, and the thresholds still count it.

const dir = process.env.NODE_V8_COVERAGE;

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

if (dir) {
  process.on("exit", () => {
    for (const name of readdirSync(dir)) {
      const pid = /^coverage-(\d+)-/.exec(name)?.[1];
      if (!pid || running(Number(pid))) continue;
      const file = join(dir, name);
      // Another test file's process may have cleared it first.
      if (statSync(file, { throwIfNoEntry: false })?.size === 0) rmSync(file, { force: true });
    }
  });
}
