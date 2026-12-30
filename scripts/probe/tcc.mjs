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
const setup = () => { const r = run("npx", ["guidepup", "setup", "--ci"], 400_000); return `${r.ok ? "PASSED" : "FAILED"} in ${r.s}s ${r.out.split("\n").filter((l) => /Error|error|authorized|\(-\d+\)/.test(l)).join(" / ").slice(0, 500)}`; };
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
const agent = "client='/opt/hca/hosted-compute-agent' and service='kTCCServiceAppleEvents' and indirect_object_identifier='com.apple.systemevents'";
const agentRow = () => sql(`select auth_value, auth_reason, length(csreq), hex(indirect_object_code_identity) from access where ${agent}`);
const loop = (command) => { const child = spawn("bash", ["-c", `while true; do ${command} >/dev/null 2>&1; sleep 0.3; done`], { stdio: "ignore", detached: true }); return () => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }; };
const reason = (since) => sh(`log show --start '${since}' --info --debug --style compact --predicate 'process == "tccd"' | grep -iE "indirect|systemevents|System Events|prompt|validation|Refus|denied" | grep -vE "WindowServer|widget|ListenEvent" | sort | uniq -c -f 4 | tail -14 | cut -c1-420`);
const twice = async (name, stop = () => {}) => {
  for (const nth of ["first", "second"]) { const since = now(); log(`${name}: ${nth} setup`, setup()); log(`${name}: row`, agentRow()); log(`${name}: tccd`, `\n${reason(since)}`); if (nth === "first") log(`${name}: recovery`, await closePermissionPrompts({ log: () => {} })); }
  stop(); await closePermissionPrompts({ log: () => {} }); await updateTccDb(user); await sleep(1500); log(`${name}: ask after`, ask(20_000).text);
};
if (mode === "refused") {
  log("agent row", agentRow());
  const db = user.replaceAll("'", "");
  await twice("denied all along", loop(`sudo -n sqlite3 '${db}' "update access set auth_value=0, auth_reason=9 where ${agent}"`));
}
if (mode === "persist") {
  // What Guidepup's own row write leaves alone: it updates neither the requirement nor the target's identity.
  const wrong = sh("codesign -d -r- /System/Applications/Utilities/Terminal.app 2>/dev/null | sed 's/^designated => //' | csreq -r- -b /tmp/wrong.csreq; xxd -p /tmp/wrong.csreq | tr -d '\\n'");
  log("wrong identity", wrong);
  sql(`update access set indirect_object_code_identity=x'${wrong}' where ${agent}`); await sleep(1000);
  log("wrong target identity: ask", ask(20_000).text);
  await twice("wrong target identity");
  sql(`update access set indirect_object_code_identity=NULL where ${agent}`); await sleep(1000);
  const stop = loop("sudo -n killall 'System Events'");
  log("System Events never stays up: ask", ask(20_000).text);
  await twice("System Events never stays up", stop);
}
if (mode === "voiceover" || mode === "restart") {
  log("install", run("npx", ["guidepup", "install"], 300_000).out.slice(-300));
  for (let round = 1; round <= (mode === "restart" ? 8 : 4); round += 1) {
    await piled(mode === "restart" ? round % 4 : 3); log(`round ${round}: first setup`, setup()); log(`round ${round}: recovery`, await closePermissionPrompts()); log(`round ${round}: second setup`, setup());
    if (mode === "restart") continue;
    log(`round ${round}: VoiceOver`, run("node", ["-e", `(async()=>{const {voiceOver}=require("@guidepup/guidepup");await voiceOver.start();await voiceOver.next();console.log("spoke:",await voiceOver.lastSpokenPhrase());await voiceOver.stop();})().catch(e=>{console.log(String(e),String(e.cause));process.exit(1)})`], 120_000).out);
  }
}
