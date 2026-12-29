// On a Mac that is short of memory, says that GitHub runs the same command, and never stops or delays it.
//
//   node scripts/memory-note.mjs <what> <gigabytes>
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Whether macOS reports memory pressure: `kern.memorystatus_vm_pressure_level` is 1 when it has room, 2 when it warns and 4 when it is critical. */
function macIsShort() {
  if (process.platform !== "darwin") return false;
  const { stdout } = spawnSync("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { encoding: "utf8", timeout: 2000 });
  return Number(stdout) >= 2;
}

/** The note for a command that takes about `gigabytes` GB, or "" on a machine with room. */
export function memoryNote(what, gigabytes, short = macIsShort()) {
  if (!short) return "";
  return `This Mac is short of memory, and ${what} takes about ${gigabytes} GB. GitHub runs it too: read the checks job on your pull request, a draft included. No pull request yet? Push the branch and run: gh workflow run ci.yml --ref <branch>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stderr.write(memoryNote(process.argv[2], process.argv[3]));
