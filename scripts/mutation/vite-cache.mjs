import { mkdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** Whether a process still runs. One this user may not signal does. */
function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

/** The process that owns a folder: its id, null for no owner, or NaN while an owner is being written. */
function ownerOf(file) {
  try {
    return Number.parseInt(readFileSync(file, "utf8"), 10);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** Runs `create`, and says whether what it creates was still free. */
function created(create) {
  try {
    create();
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

/**
 * A Vite cache folder no other running process has, for one mutation test runner. Vite renames its
 * finished dependency build onto the cache's `deps` folder, so of two runners that build into one
 * cache at once, the second fails with ENOTEMPTY and its pages never load.
 *
 * The folders are numbered, and a runner takes the first whose owner is gone: one Stryker restarts
 * after a timeout finds its predecessor's finished build, instead of building again inside the next
 * mutant's time limit.
 */
export function claimViteCache(parent = join(root, "node_modules/.vite/mutation"), pid = process.pid, isRunning = running) {
  mkdirSync(parent, { recursive: true });
  for (let slot = 1; ; slot++) {
    const folder = join(parent, String(slot));
    const file = `${folder}.pid`;
    const owner = ownerOf(file);
    if (owner === pid) return folder;
    if (owner === null) {
      if (created(() => writeFileSync(file, String(pid), { flag: "wx" }))) return folder;
      continue;
    }
    if (Number.isNaN(owner) || isRunning(owner)) continue;
    // Two runners can find the same owner gone. The one that makes this folder takes over, and
    // reads the owner again in case another took over and finished first.
    const takeover = `${file}.${owner}`;
    if (!created(() => mkdirSync(takeover))) continue;
    try {
      if (ownerOf(file) !== owner) continue;
      writeFileSync(file, String(pid));
      return folder;
    } finally {
      rmdirSync(takeover);
    }
  }
}
