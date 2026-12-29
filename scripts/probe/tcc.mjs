// relaunch: does System Events prompt after a relaunch, with the image's rows and with only Guidepup's?
// clear: does ending the prompt's process clear a pending request, and does setup then pass?
import { spawnSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(`${process.argv[2]}/`);
const mode = process.argv[3];
const { getUserTccDbPath, updateTccDb } = require(`${process.argv[2]}/node_modules/@guidepup/setup/lib/commands/setup/macOS/updateTccDb.js`);
const user = getUserTccDbPath();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, timeout = 60_000) => { const t = Date.now(); const r = spawnSync(file, args, { encoding: "utf8", timeout, cwd: process.argv[2], maxBuffer: 1e9 }); return { ok: r.status === 0, s: Math.round((Date.now() - t) / 100) / 10, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ?? ""}`.trim() }; };
const sh = (c) => run("bash", ["-c", c], 180_000).out;
const sql = (q) => run("sudo", ["-n", "sqlite3", user, q]).out;
const log = (label, value) => console.log(`${new Date().toISOString().slice(11, 19)} ## ${label}: ${value}`);
const script = 'tell application "System Events" to get name of first process';
const ask = (timeout = 150_000) => { const r = run("/usr/bin/osascript", ["-e", script], timeout); return { ok: r.ok && r.s < 10, text: `${r.ok ? "ok" : "REFUSED"} ${r.s}s ${r.ok ? "" : r.out}` }; };
const setup = () => { const r = run("npx", ["guidepup", "setup", "--ci"], 400_000); return `${r.ok ? "PASSED" : "FAILED"} in ${r.s}s ${r.out.split("\n").filter((l) => /Error|error|\(-\d+\)/.test(l)).join(" / ").slice(0, 500)}`; };
const ae = "service='kTCCServiceAppleEvents'";
const rows = () => sql(`select client, client_type, auth_value, auth_reason, length(csreq), indirect_object_identifier, length(indirect_object_code_identity), flags from access where ${ae}`);
const procs = () => sh("ps -axo pid,etime,comm | grep -E '[t]ccd$|[U]serNotificationCenter|[S]ystem Events'").replaceAll("\n", " ; ");
const tccd = (since) => sh(`log show --start '${since}' --info --debug --style compact --predicate 'process == "tccd"' | grep -iE "indirect|AppleEvents|systemevents|System Events|prompt|hosted-compute|AUTHREQ|identity" | grep -vE "WindowServer|widget|ListenEvent" | tail -45 | cut -c1-700`);
const now = () => sh("date '+%Y-%m-%d %H:%M:%S'");

const { closePermissionPrompts } = await import(new URL("../sr-permission-prompts.mjs", import.meta.url));
const drop = () => sql(`delete from access where ${ae}`);
const spawnAsk = async () => { spawn("/usr/bin/osascript", ["-e", script], { stdio: "ignore" }); await sleep(6000); };
// Each ask that is killed leaves its prompt waiting behind the one on screen, as Guidepup's own timeouts do.
const piled = async (count) => { drop(); await sleep(1000); for (let i = 0; i < count; i += 1) { await spawnAsk(); run("sudo", ["-n", "killall", "osascript"]); await sleep(1000); } };
const states = { pending: () => piled(1), piled3: () => piled(3), piled6: () => piled(6) };
log("start", ask().text);
for (const [name, make] of Object.entries(states)) {
  for (const way of (mode.startsWith("control") ? ["plain retry", "plain retry"] : ["recovery", "recovery"])) {
    await make();
    log(`${name}: first setup`, setup());
    if (way === "recovery") log(`${name}: recovery`, await closePermissionPrompts());
    log(`${name}: ${way}, second setup`, setup());
    // Back to a clean state for the next one.
    log(`${name}: reset`, await closePermissionPrompts({ log: () => {} })); await updateTccDb(user); await sleep(1000); log(`${name}: ask after reset`, ask().text);
  }
}
