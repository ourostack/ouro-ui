#!/usr/bin/env node
// Between the screen-reader lane's two tries at Guidepup's OS setup, on macOS (ourostack/ouro-ui#7594). It prints what
// macOS recorded about who may control System Events, then clears the prompt a failed try can leave on screen, which
// outlives the process that asked. In probes that made the first setup fail with an open prompt, a plain second setup mostly
// failed (ourostack/ouro-ui actions run 52611574222) and one after this passed (run 52666308072). Why macOS first refused is not known, and a denial that lasts is not shown to be cured.
// It asks System Events nothing, because an ask can open another prompt. It always exits 0: the setup gives the verdict.
// Usage: node scripts/sr-permission-prompts.mjs [--report]   (--report only prints, and ends nothing)
import { spawnSync } from "node:child_process";
import { setTimeout } from "node:timers";
import { pathToFileURL } from "node:url";

export const EVERY_MS = 2_000;
export const QUIET_CHECKS = 5;
export const MAX_CHECKS = 90;
export const COMMAND_LIMIT_MS = 60_000;

export function run(command, args, { limit = COMMAND_LIMIT_MS, spawn = spawnSync } = {}) {
  const result = spawn(command, args, { encoding: "utf8", timeout: limit, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error?.message ?? ""}`.trim() };
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const rows = "select client, auth_value, auth_reason from access where service = 'kTCCServiceAppleEvents' and indirect_object_identifier = 'com.apple.systemevents'";
const database = "Library/Application Support/com.apple.TCC/TCC.db";
const reports = [
  ["Who may control System Events, from the user's database (client|2 allows, 0 denies|why)", "sudo", ["-n", "sqlite3", "-readonly", `${process.env.HOME}/${database}`, rows]],
  ["Who may control System Events, from the system's database", "sudo", ["-n", "sqlite3", "-readonly", `/${database}`, rows]],
  ["Processes that ask, answer or show a prompt (a running UserNotificationCenter need not be showing one)", "ps", ["-axo", "pid,etime,comm"], /(?:tccd|UserNotificationCenter|System Events|osascript)$/],
  ["macOS's permission log, its last 20 lines", "log", ["show", "--last", "8m", "--style", "compact", "--predicate", 'process == "tccd" AND (eventMessage CONTAINS "indirect object" OR eventMessage CONTAINS "AccessRequestIndirect: " OR eventMessage CONTAINS "target identity")']],
];

const last = (output, only = /./) => output.split("\n").filter((line) => only.test(line)).slice(-20).map((line) => line.slice(0, 300)).join("\n");

/** Ends every process of that name: "ended", "none" when there was none, or "unknown" when the command could not say. */
function end(exec, name) {
  const { ok, output } = exec("sudo", ["-n", "killall", name]);
  if (ok) return { result: "ended" };
  return /No matching processes/.test(output) ? { result: "none" } : { result: "unknown", output };
}

/** Prints what macOS recorded about who may control System Events, and changes nothing. */
export function report({ exec = run, log = console.log } = {}) {
  for (const [title, command, args, only] of reports) {
    const { ok, output } = exec(command, args);
    log(`${title}:\n${ok ? last(output, only) || "(nothing)" : `could not tell: ${last(output)}`}`);
  }
}

/**
 * Prints the report, then ends the process that shows permission prompts until it stays gone, and ends System Events and
 * tccd. Returns "quiet", "prompting" when that process keeps coming back, or "unknown".
 */
export async function closePermissionPrompts({ exec = run, sleep = wait, log = console.log } = {}) {
  report({ exec, log });
  end(exec, "osascript");
  let ended = 0;
  let quiet = 0;
  for (let check = 0; check < MAX_CHECKS && quiet < QUIET_CHECKS; check += 1) {
    const { result, output } = end(exec, "UserNotificationCenter");
    if (result === "unknown") {
      log(`Could not tell whether a permission prompt is open, so System Events and tccd were left alone: ${output || "killall gave no reason"}`);
      return "unknown";
    }
    if (result === "ended") {
      ended += 1;
      quiet = 0;
    } else quiet += 1;
    await sleep(EVERY_MS);
  }
  if (quiet < QUIET_CHECKS) {
    log(`The process that shows permission prompts keeps coming back (times ended: ${ended}), so System Events and tccd were left alone.`);
    return "prompting";
  }
  log(`The process that shows permission prompts has stayed gone (times ended: ${ended}).`);
  // A precaution, with no shown effect: probes recovered as often without it. macOS starts each again when next asked.
  for (const name of ["System Events", "tccd"]) {
    const { result, output } = end(exec, name);
    log(`${name}: ${{ ended: "ended", none: "was not running", unknown: `could not tell: ${output || "killall gave no reason"}` }[result]}`);
  }
  await sleep(EVERY_MS);
  return "quiet";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.includes("--report")) report();
  else await closePermissionPrompts();
}
