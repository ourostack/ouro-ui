// Does macOS's tccd honour Guidepup's TCC rows as soon as they are written, and does restarting tccd clear a refusal?
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { homedir } from "node:os";
const require = createRequire(`${process.argv[2]}/`);
const lib = `${process.argv[2]}/node_modules/@guidepup/setup/lib/commands/setup/macOS`;
const { updateTccDb, getUserTccDbPath, SYSTEM_PATH } = require(`${lib}/updateTccDb.js`);
const user = getUserTccDbPath();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const sh = (command) => { const r = spawnSync("bash", ["-c", command], { encoding: "utf8", timeout: 60_000 }); return `${r.stdout ?? ""}${r.stderr ?? ""}`.trim(); };
const sql = (db, q) => sh(`sudo -n sqlite3 "${db}" "${q}"`);
const ask = (script) => { const t = Date.now(); const r = spawnSync("/usr/bin/osascript", ["-e", script], { encoding: "utf8", timeout: 12_000 }); const ms = Date.now() - t; return r.status === 0 ? `ok ${ms}ms` : `REFUSED ${ms}ms ${(r.stderr || String(r.error ?? r.signal)).trim()}`; };
const events = () => ask('tell application "System Events" to get name of first process');
const keys = () => ask('tell application "System Events" to key code 63');
const both = () => `events ${events()} | keys ${keys()}`;
const tccd = () => sh("pgrep -lx tccd; ps -axo pid,user,etime,comm | grep '[t]ccd'").replaceAll("\n", " ; ");
const rows = (db, service) => sql(db, `select client, auth_value, auth_reason, coalesce(indirect_object_identifier,''), last_modified from access where service='${service}' and (service!='kTCCServiceAppleEvents' or indirect_object_identifier='com.apple.systemevents')`);
const log = (label, value) => console.log(`## ${label}\n${value}\n`);

log("system", sh("sw_vers; csrutil status; uptime; id; ps -o pid,ppid,comm -p $PPID"));
log("parents", sh("p=$$; while [ $p -gt 1 ]; do ps -o pid=,ppid=,command= -p $p | cut -c1-160; p=$(ps -o ppid= -p $p | tr -d ' '); done"));
log("tccd", tccd());
for (const [name, db] of [["user", user], ["system", SYSTEM_PATH]]) for (const s of ["kTCCServiceAppleEvents", "kTCCServiceAccessibility", "kTCCServicePostEvent"]) log(`image rows ${name} ${s}`, rows(db, s));
log("before any write", both());
for (const [name, db] of [["user", user], ["system", SYSTEM_PATH]]) { try { await updateTccDb(db); log(`write ${name}`, "ok"); } catch (e) { log(`write ${name}`, `FAILED ${e.cause?.message ?? e}`); } }
log("after the write", both());

const counts = {};
const count = (k, v) => { (counts[k] ??= { ok: 0, refused: 0 })[v.startsWith("ok") ? "ok" : "refused"]++; };
for (let i = 1; i <= 12; i++) {
  sql(user, "update access set auth_value=0 where service='kTCCServiceAppleEvents' and indirect_object_identifier='com.apple.systemevents'");
  if (i % 2) sh("sudo -n killall tccd"); // Odd rounds: a tccd that starts on the denial.
  await sleep(1000);
  const denied = events();
  count(`denied row (${i % 2 ? "new" : "old"} tccd)`, denied);
  await updateTccDb(user);
  const now = events();
  count(`allow written over it (${i % 2 ? "new" : "old"} tccd)`, now);
  let later = "", restarted = "";
  if (!now.startsWith("ok")) {
    await sleep(8000);
    later = events(); count("still 8 s later", later);
    if (!later.startsWith("ok")) { sh("sudo -n killall tccd"); await sleep(1000); restarted = events(); count("after tccd restart", restarted); }
  }
  console.log(`round ${i}: denied=[${denied}] written=[${now}] later=[${later}] restarted=[${restarted}]`);
}
log("AppleEvents counts", JSON.stringify(counts, null, 1));

const sys = {};
const tally = (k, v) => { (sys[k] ??= { ok: 0, refused: 0 })[v.startsWith("ok") ? "ok" : "refused"]++; };
for (let i = 1; i <= 8; i++) {
  sql(SYSTEM_PATH, "update access set auth_value=0 where service in ('kTCCServiceAccessibility','kTCCServicePostEvent')");
  if (i % 2) sh("sudo -n killall tccd");
  await sleep(1000);
  const denied = keys(); tally("keys denied row", denied);
  try { await updateTccDb(SYSTEM_PATH); } catch (e) { console.log(`system write failed: ${e.cause?.message}`); }
  const now = keys(); tally("keys allow written", now);
  let restarted = "";
  if (!now.startsWith("ok")) { sh("sudo -n killall tccd"); await sleep(1000); restarted = keys(); tally("keys after tccd restart", restarted); }
  console.log(`keys round ${i}: denied=[${denied}] written=[${now}] restarted=[${restarted}]`);
}
log("keystroke counts", JSON.stringify(sys, null, 1));
log("tccd log", sh(`log show --last 4m --style compact --predicate 'process == "tccd" AND (eventMessage CONTAINS "systemevents" OR eventMessage CONTAINS "AUTHREQ_RESULT")' | tail -60 | cut -c1-420`));
