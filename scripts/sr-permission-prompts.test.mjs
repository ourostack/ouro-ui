import assert from "node:assert/strict";
import { test } from "node:test";
import { closePermissionPrompts, EVERY_MS, QUIET_CHECKS } from "./sr-permission-prompts.mjs";

const none = { ok: false, output: "No matching processes were found" };

/** A fake macOS whose prompt process answers each check in turn, then is gone for good. Records every command and wait. */
function fakeMac({ checks = [], every, reports = (command) => ({ ok: true, output: `a line of ${command}` }) } = {}) {
  const events = [];
  const logs = [];
  const answers = [...checks];
  const exec = (command, args) => {
    events.push([command, ...args].join(" "));
    if (!args.includes("killall")) return reports(command, args);
    if (!args.includes("UserNotificationCenter")) return { ok: true, output: "" };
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
  assert.match(mac.logs.at(-1), /ended 2 times and has stayed gone/);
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

test("sr-permission-prompts restarts System Events and tccd only once no prompt is left", async () => {
  const mac = fakeMac({ checks: [prompt] });
  await closePermissionPrompts(mac.options);
  assert.deepEqual(mac.events.slice(-3), ["sudo -n killall System Events", "sudo -n killall tccd", EVERY_MS]);
  assert.ok(mac.events.lastIndexOf(check) < mac.events.indexOf("sudo -n killall System Events"));
});

test("sr-permission-prompts stops, says so and restarts nothing when prompts never end", async () => {
  const mac = fakeMac({ every: prompt });
  assert.equal(await closePermissionPrompts(mac.options), "prompting");
  assert.match(mac.logs.at(-1), /keeps coming back/);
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
