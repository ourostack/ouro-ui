// Which client does macOS check when a job's osascript asks System Events, and does Guidepup's write recover a row whose
// code requirement (csreq) no longer matches?
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(`${process.argv[2]}/`);
const lib = `${process.argv[2]}/node_modules/@guidepup/setup/lib/commands/setup/macOS`;
const { updateTccDb, getUserTccDbPath, SYSTEM_PATH } = require(`${lib}/updateTccDb.js`);
const user = getUserTccDbPath();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, timeout = 60_000) => { const r = spawnSync(file, args, { encoding: "utf8", timeout }); return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ?? ""}`.trim() }; };
const sh = (c) => run("bash", ["-c", c]).out;
const sql = (db, q) => run("sudo", ["-n", "sqlite3", db, q]).out;
const events = () => { const r = run("/usr/bin/osascript", ["-e", 'tell application "System Events" to get name of first process'], 12_000); return r.ok ? "ok" : `REFUSED ${r.out}`; };
const keys = () => { const r = run("/usr/bin/osascript", ["-e", 'tell application "System Events" to key code 63'], 12_000); return r.ok ? "ok" : `REFUSED ${r.out}`; };
const log = (label, value) => console.log(`## ${label}\n${value}\n`);
const ae = "service='kTCCServiceAppleEvents' and indirect_object_identifier='com.apple.systemevents'";
const clients = ["/bin/bash", "/usr/bin/osascript", "/opt/hca/hosted-compute-agent", "/opt/hca/start_hca.sh", "/usr/local/opt/runner/provisioner/provisioner"];

log("agent", sh("ls -la /opt/hca; codesign -dvv -r- /opt/hca/hosted-compute-agent 2>&1; codesign -dv -r- /usr/bin/osascript 2>&1"));
for (const [n, db] of [["user", user], ["system", SYSTEM_PATH]]) log(`csreq rows ${n}`, sql(db, `select service, client, auth_value, auth_reason, length(csreq), hex(csreq) from access where (${ae}) or service in ('kTCCServiceAccessibility','kTCCServicePostEvent')`));
const save = sh(`sudo -n cp "${user}" /tmp/user.db; sudo -n cp "${SYSTEM_PATH}" /tmp/sys.db; ls -la /tmp/*.db`);
log("saved", save);

log("one client denied at a time, user db", "");
for (const c of clients) {
  const was = sql(user, `select auth_value from access where ${ae} and client='${c}'`);
  sql(user, `update access set auth_value=0 where ${ae} and client='${c}'`); await sleep(1000);
  console.log(`denied ${c} (was ${was}): ${events()}`);
  sql(user, `update access set auth_value=${was || 2} where ${ae} and client='${c}'`); await sleep(1000);
}
log("keys, one client denied at a time, both services, system db", "");
for (const c of clients) {
  const q = `service in ('kTCCServiceAccessibility','kTCCServicePostEvent') and client='${c}'`;
  sql(SYSTEM_PATH, `update access set auth_value=0 where ${q}`); await sleep(1000);
  console.log(`denied ${c}: ${keys()}`);
  sql(SYSTEM_PATH, `update access set auth_value=2 where ${q}`); await sleep(1000);
}
// A requirement nothing on this Mac meets: Terminal's own, on each client.
for (const c of clients) {
  const old = sql(user, `select quote(csreq) from access where ${ae} and client='${c}'`) || "NULL";
  const other = sh("codesign -d -r- /System/Applications/Utilities/Terminal.app 2>/dev/null | sed -n 's/^designated => //p' > /tmp/req.txt; csreq -r- -b /tmp/req.bin < /tmp/req.txt; xxd -p /tmp/req.bin | tr -d '\\n'");
  sql(user, `update access set csreq=X'${other}' where ${ae} and client='${c}'`); await sleep(1000);
  const wrong = events();
  await updateTccDb(user); const written = events();
  await updateTccDb(user); const twice = events();
  sh("sudo -n killall tccd"); await sleep(1500); const restarted = events();
  sql(user, `update access set csreq=NULL where ${ae} and client='${c}'`); await sleep(1000); const cleared = events();
  console.log(`csreq of ${c}: wrong=[${wrong}] guidepup=[${written}] again=[${twice}] tccd restarted=[${restarted}] csreq NULL=[${cleared}]`);
  sql(user, `update access set csreq=${old} where ${ae} and client='${c}'`); await sleep(500);
}
// No row at all, as when a prompt nobody answers decides.
sql(user, `delete from access where ${ae}`); await sleep(1000);
const none = events(); const rowsAfter = sql(user, `select client, auth_value, auth_reason from access where ${ae}`);
await updateTccDb(user);
log("no rows", `asked=[${none}] rows after=[${rowsAfter}] guidepup=[${events()}]`);
log("tccd log", sh(`log show --last 3m --style compact --predicate 'process == "tccd" AND (eventMessage CONTAINS "ATTRIBUTION" OR eventMessage CONTAINS[c] "requirement" OR eventMessage CONTAINS[c] "csreq" OR eventMessage CONTAINS[c] "denied" OR eventMessage CONTAINS[c] "deny")' | grep -v "Accessibility.*Accessibility" | tail -90 | cut -c1-900`));
