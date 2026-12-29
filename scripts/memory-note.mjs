// On a Mac that is short of memory, says that a pull request's checks run the same command, and never stops or delays it.
//
//   node scripts/memory-note.mjs <what> <gigabytes>
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** macOS's memory pressure: 1 with room, 2 when it warns, 4 when it is critical; 0 where no `sysctl` knows it. */
const pressure = () => Number(spawnSync("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { encoding: "utf8", timeout: 2000 }).stdout) || 0;

/** The note for a command that takes about `gigabytes` GB, or "" on a machine with room. */
export function memoryNote(what, gigabytes) {
  if (pressure() < 2) return "";
  return `This Mac is short of memory, and ${what} takes about ${gigabytes} GB. Your pull request's checks job runs it on GitHub, a draft's too. How: contributing/testing.md, "Short of memory".\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stderr.write(memoryNote(process.argv[2], process.argv[3]));
