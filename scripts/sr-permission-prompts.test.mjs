import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { closePermissionPrompts, COMMAND_LIMIT_MS, EVERY_MS, MAX_CHECKS, QUIET_CHECKS, report, run } from "./sr-permission-prompts.mjs";

const none = { ok: false, output: "No matching processes were found" };

/** A fake macOS whose prompt process answers each check in turn, then is gone for good. Records every command and wait. */
function fakeMac({ checks = [], every, services = {}, reports = (command) => ({ ok: true, output: `a line of ${command}` }) } = {}) {
  const events = [];
  const logs = [];
  const answers = [...checks];
  const exec = (command, args) => {
    events.push([command, ...args].join(" "));
    if (!args.includes("killall")) return reports(command, args);
    if (!args.includes("UserNotificationCenter")) return services[args.at(-1)] ?? { ok: true, output: "" };
    return every ?? answers.shift() ?? none;
  };
  return { events, logs, options: { exec, sleep: async (ms) => { events.push(ms); }, log: (line) => logs.push(line) } };
}

const prompt = { ok: true, output: "" };
const check = "sudo -n killall UserNotificationCenter";

test("sr-permission-prompts ends each prompt that opens after another closes, until none has come back for five checks", async () => {
  const mac = fakeMac({ checks: [prompt, none, none, none, none, prompt] });
  assert.equal(await closePermissionPrompts(mac.options), "quiet");
  assert.equal(mac.events.filter((event) => event === check).length, 6 + QUIET_CHECKS);
  assert.equal(QUIET_CHECKS, 5);
  assert.match(mac.logs.at(-3), /has stayed gone \(times ended: 2\)/);
});

test("sr-permission-prompts waits two seconds after every check, so a prompt has time to open", async () => {
  const mac = fakeMac({ checks: [prompt] });
  await closePermissionPrompts(mac.options);
  assert.equal(EVERY_MS, 2_000);
  mac.events.forEach((event, index) => { if (event === check) assert.equal(mac.events[index + 1], EVERY_MS); });
});

test("sr-permission-prompts prints what macOS recorded before it ends anything, and says when it could not read it", async () => {
  const mac = fakeMac({ reports: (command, args) => {
    if (command === "ps") return { ok: true, output: "  1 01:00 /sbin/launchd\n  9 00:10 /usr/bin/osascript" };
    if (command === "log") return { ok: false, output: "log: no access" };
    return { ok: true, output: args.includes("/Library/Application Support/com.apple.TCC/TCC.db") ? "" : "/opt/agent|0|9" };
  } });
  await closePermissionPrompts(mac.options);
  assert.match(mac.logs[0], /user's database.*:\n\/opt\/agent\|0\|9$/);
  assert.match(mac.logs[1], /system's database:\n\(nothing\)$/);
  assert.match(mac.logs[2], /:\n {2}9 00:10 \/usr\/bin\/osascript$/);
  assert.match(mac.logs[3], /:\ncould not tell: log: no access$/);
  assert.equal(mac.events.findIndex((event) => String(event).includes("killall")), 4, "after the four reports");
});

test("sr-permission-prompts never asks System Events, which could open another prompt", async () => {
  const mac = fakeMac({ checks: [prompt] });
  await closePermissionPrompts(mac.options);
  const commands = mac.events.filter((event) => typeof event === "string");
  // The only commands it may run. None goes through a shell, so none can hide an ask.
  for (const command of commands) assert.match(command, /^(?:sudo -n sqlite3 -readonly \S*\/Library\/Application Support\/com\.apple\.TCC\/TCC\.db select |ps -axo |log show |sudo -n killall (?:osascript|UserNotificationCenter|System Events|tccd)$)/);
  assert.ok(commands.indexOf("sudo -n killall osascript") < commands.indexOf(check), "the asker ends before its prompt");
});

test("sr-permission-prompts ends System Events and tccd only once no prompt is left", async () => {
  const mac = fakeMac({ checks: [prompt] });
  await closePermissionPrompts(mac.options);
  assert.deepEqual(mac.events.slice(-3), ["sudo -n killall System Events", "sudo -n killall tccd", EVERY_MS]);
  assert.ok(mac.events.lastIndexOf(check) < mac.events.indexOf("sudo -n killall System Events"));
});

test("sr-permission-prompts stops after three minutes of checks, says so and leaves the rest alone when prompts never end", async () => {
  const mac = fakeMac({ every: prompt });
  assert.equal(await closePermissionPrompts(mac.options), "prompting");
  assert.match(mac.logs.at(-1), /keeps coming back \(times ended: 90\)/);
  assert.equal(mac.events.filter((event) => event === check).length * EVERY_MS, 180_000);
  assert.equal(MAX_CHECKS, 90);
  assert.equal(mac.events.some((event) => String(event).endsWith("tccd")), false);
});

test("sr-permission-prompts says it could not tell, never that no prompt is open, when killall does not run", async () => {
  for (const output of ["sudo: a password is required", "spawnSync sudo ETIMEDOUT", ""]) {
    const mac = fakeMac({ every: { ok: false, output } });
    assert.equal(await closePermissionPrompts(mac.options), "unknown");
    assert.match(mac.logs.at(-1), /^Could not tell whether a permission prompt is open/);
    assert.equal(mac.events.some((event) => String(event).endsWith("tccd")), false);
  }
});

test("sr-permission-prompts says of System Events and tccd each whether it was ended, was not running, or could not be told", async () => {
  const refused = { ok: false, output: "sudo: a password is required" };
  const silent = { ok: false, output: "" };
  const cases = [
    [{ "System Events": none, tccd: prompt }, ["System Events: was not running", "tccd: ended"]],
    [{ "System Events": prompt, tccd: refused }, ["System Events: ended", "tccd: could not tell: sudo: a password is required"]],
    [{ "System Events": silent, tccd: none }, ["System Events: could not tell: killall gave no reason", "tccd: was not running"]],
  ];
  for (const [services, said] of cases) {
    const mac = fakeMac({ services });
    assert.equal(await closePermissionPrompts(mac.options), "quiet");
    assert.deepEqual(mac.logs.slice(-2), said);
  }
});

test("sr-permission-prompts reads who may control System Events, and the last eight minutes of tccd's log about it", () => {
  const mac = fakeMac();
  report(mac.options);
  const [user, system, processes, log] = mac.events;
  for (const query of [user, system]) assert.match(query, /TCC\.db select client, auth_value, auth_reason from access where service = 'kTCCServiceAppleEvents' and indirect_object_identifier = 'com\.apple\.systemevents'$/);
  assert.ok(user.includes(`${process.env.HOME}/Library/`) && system.includes("-readonly /Library/"));
  assert.equal(processes, "ps -axo pid,etime,comm");
  assert.equal(log, 'log show --last 8m --style compact --predicate process == "tccd" AND (eventMessage CONTAINS "indirect object" OR eventMessage CONTAINS "AccessRequestIndirect: " OR eventMessage CONTAINS "target identity")');
});

test("sr-permission-prompts prints the newest twenty lines of the log, and every process that asks, answers or prompts", () => {
  const asking = ["/usr/bin/osascript", "/System/Library/CoreServices/System Events.app/Contents/MacOS/System Events", "/System/Library/CoreServices/UserNotificationCenter.app/Contents/MacOS/UserNotificationCenter", "/System/Library/PrivateFrameworks/TCC.framework/Support/tccd"].map((path) => `  9 00:10 ${path}`);
  const lines = Array.from({ length: 25 }, (_, index) => `line ${index + 1}`);
  const mac = fakeMac({ reports: (command) => ({ ok: true, output: (command === "ps" ? ["  1 01:00 /sbin/launchd", ...asking] : lines).join("\n") }) });
  report(mac.options);
  assert.deepEqual(mac.logs[2].split("\n").slice(1), asking);
  assert.deepEqual(mac.logs[3].split("\n").slice(1), lines.slice(5));
});

test("sr-permission-prompts' report ends nothing and waits for nothing", () => {
  const mac = fakeMac({ checks: [prompt] });
  report(mac.options);
  assert.equal(mac.events.length, 4);
  assert.equal(mac.events.some((event) => typeof event !== "string" || event.includes("kill")), false);
});

test("sr-permission-prompts gives up on a command that hangs, after a minute by default", () => {
  let limit;
  run("ps", [], { spawn: (command, args, options) => { limit = options.timeout; return { status: 0 }; } });
  assert.equal(limit, 60_000);
  assert.equal(COMMAND_LIMIT_MS, 60_000);
  const { ok, output } = run(process.execPath, ["-e", "setTimeout(() => {}, 600_000)"], { limit: 200 });
  assert.equal(ok, false);
  assert.match(output, /ETIMEDOUT/);
});

test("sr-permission-prompts, started as each workflow step starts it, only prints with --report and clears the prompt without it", () => {
  const folder = scratchDir("sr-permission-prompts-");
  const calls = join(folder, "calls");
  // The only commands on the PATH are these fakes, so nothing on the machine running this test is read or ended.
  for (const name of ["sudo", "ps", "log"]) writeFileSync(join(folder, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\necho "sudo: a password is required"\nexit 1\n`, { mode: 0o755 });
  const start = (...flags) => {
    writeFileSync(calls, "");
    const { status, stdout } = spawnSync(process.execPath, [fileURLToPath(new URL("./sr-permission-prompts.mjs", import.meta.url)), ...flags], { encoding: "utf8", env: { PATH: folder, HOME: folder } });
    return { status, stdout, called: readFileSync(calls, "utf8").trim().split("\n") };
  };
  const printed = start("--report");
  assert.equal(printed.status, 0);
  assert.deepEqual(printed.called.map((call) => call.split(" ").slice(0, 3).join(" ")), ["sudo -n sqlite3", "sudo -n sqlite3", "ps -axo pid,etime,comm", "log show --last"]);
  assert.equal(printed.stdout.match(/could not tell: /g).length, 4);
  const cleared = start();
  assert.equal(cleared.status, 0);
  assert.deepEqual(cleared.called.slice(4), ["sudo -n killall osascript", "sudo -n killall UserNotificationCenter"]);
  assert.match(cleared.stdout, /Could not tell whether a permission prompt is open/);
});
