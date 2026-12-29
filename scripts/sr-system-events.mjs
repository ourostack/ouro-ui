#!/usr/bin/env node
// Between the screen-reader lane's two tries at Guidepup's OS setup, on macOS: says why System Events refused, then gives
// the second try a fresh one. A permission prompt nobody answers leaves the running System Events stuck, and Guidepup's
// permission rows do not free it, so a plain retry asks the same stuck process again (ourostack/ouro-ui#7594).
// It always exits 0: the setup after it gives the verdict. Usage: node scripts/sr-system-events.mjs
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROUNDS = 3;
const ASK_MS = 10_000;

function run(command, args, timeout = 30_000) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, timedOut: result.error?.code === "ETIMEDOUT", output: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const reports = [
  ["Who may control System Events (2 allows, 0 denies)", "sudo", ["-n", "sqlite3", `${process.env.HOME}/Library/Application Support/com.apple.TCC/TCC.db`, "select client, auth_value, auth_reason from access where service = 'kTCCServiceAppleEvents' and indirect_object_identifier = 'com.apple.systemevents'"]],
  ["Processes (UserNotificationCenter shows a permission prompt)", "bash", ["-c", "ps -axo pid,etime,comm | grep -E '[t]ccd$|[U]serNotificationCenter$|[S]ystem Events$|[o]sascript$'"]],
  ["macOS's permission log", "bash", ["-c", `log show --last 8m --style compact --predicate 'process == "tccd" AND (eventMessage CONTAINS "indirect object" OR eventMessage CONTAINS "AccessRequestIndirect: " OR eventMessage CONTAINS "target identity")' | tail -20 | cut -c1-300`]],
];

/** Prints what macOS says about the refusal, then restarts System Events until it answers. Returns "answers", "refused" or "stuck". */
export async function recoverSystemEvents({ exec = run, sleep = wait, log = console.log } = {}) {
  for (const [title, command, args] of reports) log(`${title}:\n${exec(command, args, 60_000).output || "(nothing)"}`);
  for (let round = 1; round <= ROUNDS; round += 1) {
    // The asker and the prompt go first, so neither holds the fresh System Events.
    for (const name of ["osascript", "UserNotificationCenter", "System Events"]) exec("sudo", ["-n", "killall", name]);
    await sleep(2_000);
    const answer = exec("/usr/bin/osascript", ["-e", 'tell application "System Events" to get name of first process'], ASK_MS);
    if (answer.ok) {
      log(`System Events answers after ${round} restart${round === 1 ? "" : "s"}.`);
      return "answers";
    }
    if (!answer.timedOut) {
      // A refusal at once is a permission row, which the next setup writes over.
      log(`System Events is running and refused at once: ${answer.output}`);
      return "refused";
    }
    log(`System Events gave no answer in ${ASK_MS / 1000} s after restart ${round} of ${ROUNDS}.`);
  }
  return "stuck";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await recoverSystemEvents();
