#!/usr/bin/env node
// Between the screen-reader lane's two tries at Guidepup's OS setup, on macOS (ourostack/ouro-ui#7594). It prints what
// macOS recorded about who may control System Events, then clears what a failed try can leave running: the prompt on
// screen, which outlives the process that asked, and System Events and tccd themselves. The setup after it writes its own
// permission rows. This asks System Events nothing, because an ask can open another prompt. It always exits 0: the setup
// after it gives the verdict.
// Usage: node scripts/sr-permission-prompts.mjs
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const EVERY_MS = 2_000;
export const QUIET_CHECKS = 5;
const MAX_CHECKS = 90;

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });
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

/**
 * Prints what macOS recorded about the refusal, then ends the process that shows permission prompts until it stays gone, and
 * restarts System Events and tccd. Returns "quiet", "prompting" when that process keeps coming back, or "unknown".
 */
export async function closePermissionPrompts({ exec = run, sleep = wait, log = console.log } = {}) {
  for (const [title, command, args, only] of reports) {
    const { ok, output } = exec(command, args);
    log(`${title}:\n${ok ? last(output, only) || "(nothing)" : `could not tell: ${last(output)}`}`);
  }
  end(exec, "osascript");
  let ended = 0;
  let quiet = 0;
  for (let check = 0; check < MAX_CHECKS && quiet < QUIET_CHECKS; check += 1) {
    const { result, output } = end(exec, "UserNotificationCenter");
    if (result === "unknown") {
      log(`Could not tell whether a permission prompt is open, so nothing was restarted: ${output || "killall gave no reason"}`);
      return "unknown";
    }
    if (result === "ended") {
      ended += 1;
      quiet = 0;
    } else quiet += 1;
    await sleep(EVERY_MS);
  }
  if (quiet < QUIET_CHECKS) {
    log(`The process that shows permission prompts was ended ${ended} times and keeps coming back, so nothing was restarted.`);
    return "prompting";
  }
  // Only once no prompt is up: restarting them under an open prompt left a probe's Mac refusing for good.
  const restarted = ["System Events", "tccd"].map((name) => `${name}: ${end(exec, name).result}`);
  await sleep(EVERY_MS);
  log(`The process that shows permission prompts was ended ${ended} times and has stayed gone. Restarted (macOS starts each again when it is next asked): ${restarted.join(", ")}.`);
  return "quiet";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await closePermissionPrompts();
