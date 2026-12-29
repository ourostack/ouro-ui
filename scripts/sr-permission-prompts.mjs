#!/usr/bin/env node
// Between the screen-reader lane's two tries at Guidepup's OS setup, on macOS: says why System Events refused, then closes
// the permission prompts that wait for an answer nobody will give. macOS shows them one at a time, 120 s each, and keeps
// them after the process that asked has gone; one that ends unanswered writes a refusal over Guidepup's permission rows.
// So a plain retry can meet the first try's prompts (ourostack/ouro-ui#7594). This asks System Events nothing, since asking
// now would add a prompt: the setup after it writes its rows first, then asks. It always exits 0: that setup gives the verdict.
// Usage: node scripts/sr-permission-prompts.mjs
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const EVERY_MS = 2_000;
const QUIET_CHECKS = 5;
const MAX_CHECKS = 90;

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const reports = [
  ["Who may control System Events (2 allows, 0 denies; reason 9 is a prompt nobody answered)", "sudo", ["-n", "sqlite3", `${process.env.HOME}/Library/Application Support/com.apple.TCC/TCC.db`, "select client, auth_value, auth_reason from access where service = 'kTCCServiceAppleEvents' and indirect_object_identifier = 'com.apple.systemevents'"]],
  ["Processes (UserNotificationCenter shows a permission prompt)", "bash", ["-c", "ps -axo pid,etime,comm | grep -E '[t]ccd$|[U]serNotificationCenter$|[S]ystem Events$|[o]sascript$'"]],
  ["macOS's permission log", "bash", ["-c", `log show --last 8m --style compact --predicate 'process == "tccd" AND (eventMessage CONTAINS "indirect object" OR eventMessage CONTAINS "AccessRequestIndirect: " OR eventMessage CONTAINS "target identity")' | tail -20 | cut -c1-300`]],
];

/** Prints what macOS says about the refusal, then closes permission prompts until none has opened for a while. Returns "quiet" or "prompting". */
export async function closePermissionPrompts({ exec = run, sleep = wait, log = console.log } = {}) {
  for (const [title, command, args] of reports) log(`${title}:\n${exec(command, args).output || "(nothing)"}`);
  exec("sudo", ["-n", "killall", "osascript"]);
  let closed = 0;
  let quiet = 0;
  for (let check = 0; check < MAX_CHECKS && quiet < QUIET_CHECKS; check += 1) {
    // killall succeeds only when a prompt was open.
    if (exec("sudo", ["-n", "killall", "UserNotificationCenter"]).ok) {
      closed += 1;
      quiet = 0;
    } else quiet += 1;
    await sleep(EVERY_MS);
  }
  const done = quiet === QUIET_CHECKS;
  log(done ? `No permission prompt is waiting now; closed ${closed}.` : `Permission prompts still open after ${closed} were closed.`);
  return done ? "quiet" : "prompting";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await closePermissionPrompts();
