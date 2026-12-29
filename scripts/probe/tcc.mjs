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
const relaunch = async (label, times) => {
  for (let i = 1; i <= times; i += 1) {
    const since = now();
    const kill = run("sudo", ["-n", "killall", "System Events"]);
    await sleep(i % 2 ? 300 : 2000);
    const answer = ask();
    log(`${label} ${i}`, `kill ${kill.ok ? "ok" : kill.out} -> ${answer.text}`);
    if (!answer.ok) { log("rows", `\n${rows()}`); log("tccd", `\n${tccd(since)}`); return false; }
  }
  return true;
};

log("procs before any ask", procs());
log("image rows", `\n${rows()}`);
if (mode === "clear") {
  for (const killer of ["UserNotificationCenter", "none"]) {
    sql(`delete from access where ${ae}`); await sleep(1000);
    const t = Date.now(); let err = "";
    const child = spawn("/usr/bin/osascript", ["-e", script]); child.stderr.on("data", (d) => { err += d; });
    child.on("exit", (code) => log("asker", `exited ${code} after ${Math.round((Date.now() - t) / 1000)}s ${err.trim()}`));
    await sleep(6000); log("prompt up", procs());
    await updateTccDb(user); log("guidepup wrote", rows().split("\n").filter((r) => r.includes("compute-agent")).join(" "));
    if (killer !== "none") { log("kill", run("sudo", ["-n", "killall", killer]).out || "ok"); }
    await sleep(3000);
    log("rows now", rows().split("\n").filter((r) => r.includes("compute-agent")).join(" "));
    log("ask", ask().text);
    log("rows then", rows().split("\n").filter((r) => r.includes("compute-agent")).join(" "));
    log("setup", setup()); log("setup again", setup());
  }
} else {
  await relaunch("image rows, relaunch", 20);
  await updateTccDb(user);
  await relaunch("image + guidepup rows, relaunch", 20);
  sql(`delete from access where ${ae}`); await sleep(1000);
  await updateTccDb(user);
  await relaunch("guidepup rows only, relaunch", 10);
}
