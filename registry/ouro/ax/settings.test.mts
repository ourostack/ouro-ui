import { test } from "node:test";
import assert from "node:assert/strict";
import { defineSettings } from "#ouro-ax/settings.ts";

const manifest = { settings: [{ name: "sending", about: "Whether the tool may send as you.", values: ["on", "off"], default: "off" }] };

test("lines and refusals read the same declaration", () => {
  const t = defineSettings(manifest);
  assert.deepEqual(t.lines(), ["sending: on or off (off, the default). Whether the tool may send as you."]);
  assert.deepEqual(t.lines({ sending: "on" }), ["sending: on or off (on). Whether the tool may send as you."]);
  assert.equal(t.check("sending", "on"), "on");
  assert.equal(t.get("sending").default, "off");
  assert.throws(() => t.check("sending", "maybe"), /"maybe" is not a value of sending\. Fix: one of on, off\./);
  assert.throws(() => t.get("nope"), /there is no setting "nope"\. Fix: one of sending\./);
});

test("a repeated name, an empty value list or a default outside the values fails when the tool starts", () => {
  const s = manifest.settings[0]!;
  assert.throws(() => defineSettings({ settings: [s, s] }), /declared twice/);
  assert.throws(() => defineSettings({ settings: [{ ...s, values: [] }] }), /takes no values/);
  assert.throws(() => defineSettings({ settings: [{ ...s, default: "auto" }] }), /Fix: make it one of on, off\./);
});
