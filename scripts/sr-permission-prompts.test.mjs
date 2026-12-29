import assert from "node:assert/strict";
import { test } from "node:test";
import { closePermissionPrompts } from "./sr-permission-prompts.mjs";

/** A fake macOS where `open` prompts wait, one shown at a time: ending the one on screen shows the next. */
function fakeMac(open) {
  const calls = [];
  const logs = [];
  const exec = (command, args) => {
    calls.push([command, ...args].join(" "));
    if (!args.includes("UserNotificationCenter")) return { ok: true, output: "a line" };
    if (open === 0) return { ok: false, output: "No matching processes were found" };
    open -= 1;
    return { ok: true, output: "" };
  };
  return { calls, logs, options: { exec, sleep: async () => {}, log: (line) => logs.push(line) }, left: () => open };
}

test("sr-permission-prompts closes each waiting prompt, one after another, until none opens", async () => {
  const mac = fakeMac(7);
  assert.equal(await closePermissionPrompts(mac.options), "quiet");
  assert.equal(mac.left(), 0);
  assert.match(mac.logs.at(-1), /closed 7\./);
});

test("sr-permission-prompts never asks System Events, which would open another prompt", async () => {
  const mac = fakeMac(2);
  await closePermissionPrompts(mac.options);
  assert.equal(mac.calls.some((call) => call.includes("tell application") || call.startsWith("/usr/bin/osascript")), false);
  assert.ok(mac.calls.indexOf("sudo -n killall osascript") < mac.calls.indexOf("sudo -n killall UserNotificationCenter"), "the asker ends before its prompt");
});

test("sr-permission-prompts stops, and says so, when prompts never end", async () => {
  const mac = fakeMac(Infinity);
  assert.equal(await closePermissionPrompts(mac.options), "prompting");
  assert.match(mac.logs.at(-1), /still open/);
});
