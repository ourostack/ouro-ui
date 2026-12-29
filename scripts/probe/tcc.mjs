// Real `guidepup setup --ci` from two bad states: a consent prompt nobody answered, and a row whose code requirement does
// not match. Which error does it give, does a second setup recover, and what does?
import { spawnSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(`${process.argv[2]}/`);
const mode = process.argv[3];
const lib = `${process.argv[2]}/node_modules/@guidepup/setup/lib/commands/setup/macOS`;
const { getUserTccDbPath } = require(`${lib}/updateTccDb.js`);
const user = getUserTccDbPath();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, timeout = 60_000) => { const t = Date.now(); const r = spawnSync(file, args, { encoding: "utf8", timeout, cwd: process.argv[2] }); return { ok: r.status === 0, s: Math.round((Date.now() - t) / 100) / 10, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ?? ""}`.trim() }; };
const sh = (c) => run("bash", ["-c", c]).out;
const sql = (q) => run("sudo", ["-n", "sqlite3", user, q]).out;
const log = (label, value) => console.log(`${new Date().toISOString().slice(11, 19)} ## ${label}: ${value}`);
const ask = (timeout = 15_000) => { const r = run("/usr/bin/osascript", ["-e", 'tell application "System Events" to get name of first process'], timeout); return `${r.ok ? "ok" : "REFUSED"} ${r.s}s ${r.ok ? "" : r.out}`; };
const setup = () => { const r = run("npx", ["guidepup", "setup", "--ci"], 400_000); return `${r.ok ? "PASSED" : "FAILED"} in ${r.s}s ${r.out.split("\n").filter((l) => /Error|error|\(-\d+\)/.test(l)).join(" / ").slice(0, 500)}`; };
const ae = "service='kTCCServiceAppleEvents' and indirect_object_identifier='com.apple.systemevents'";
const rows = () => sql(`select client, auth_value, auth_reason, length(csreq) from access where ${ae} and client like '/opt/hca%'`).replaceAll("\n", " ");
const procs = () => sh("ps -axo pid,user,etime,comm | grep -E '[t]ccd$|[U]serNotificationCenter|[u]niversalAccessAuthWarn'").replaceAll("\n", " ; ");

log("start", ask());
if (mode === "prompt") {
  sql(`delete from access where ${ae}`); await sleep(1000);
  const child = spawn("/usr/bin/osascript", ["-e", 'tell application "System Events" to get name of first process'], { stdio: "ignore" });
  await sleep(6000);
  log("prompt up", `${child.exitCode === null ? "asker waiting" : `asker exited ${child.exitCode}`} | ${procs()}`);
} else {
  sh("codesign -d -r- /System/Applications/Utilities/Terminal.app 2>&1 | sed -n 's/^.*designated => //p' > /tmp/req.txt; csreq -r /tmp/req.txt -b /tmp/req.bin");
  const hex = sh("xxd -p /tmp/req.bin | tr -d '\\n'");
  log("requirement", `${sh("cat /tmp/req.txt")} ${hex.length / 2} bytes`);
  sql(`update access set csreq=X'${hex}' where ${ae} and client='/opt/hca/hosted-compute-agent'`); await sleep(1000);
  log("asked with it", ask());
}
log("rows", rows());
log("setup 1", setup()); log("rows", rows()); log("ask", ask()); log("procs", procs());
log("setup 2", setup()); log("ask", ask());
sh("sudo -n killall tccd"); await sleep(1500);
log("ask after tccd restart", ask()); log("setup 3", setup());
sql(`update access set csreq=NULL where ${ae} and client='/opt/hca/hosted-compute-agent'`); await sleep(1000);
log("ask after csreq NULL", ask());
sh("sudo -n killall UserNotificationCenter tccd 'System Events'"); await sleep(1500);
log("ask after prompt host restart", ask()); log("setup 4", setup());
log("tccd", sh(`log show --last 25m --style compact --predicate 'process == "tccd" AND (eventMessage CONTAINS[c] "prompt" OR eventMessage CONTAINS[c] "match" OR eventMessage CONTAINS[c] "denied" OR eventMessage CONTAINS[c] "timed out" OR eventMessage CONTAINS "TCCAccessRequestIndirect")' | grep -v WindowServer | awk '!s[substr($0, 60, 90)]++' | tail -50 | cut -c1-420`));
