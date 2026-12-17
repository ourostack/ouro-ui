import { test } from "node:test";
import assert from "node:assert/strict";
import { defineCli, defineCommand } from "#ouro-ax/ax-command.ts";
import { exampleCli } from "#ouro-ax/example-cli.ts";
import { lintCli } from "#ouro-ax/lint.ts";

test("the example tool conforms: every command typed, no problems", () => {
  assert.deepEqual(lintCli(exampleCli), { typed: ["rooms", "read", "note", "post", "watch", "feedback"], loose: [], bypassed: [], undeclared: [], stale: [], problems: [], ok: true });
  assert.equal(lintCli(exampleCli, { inventory: ["rooms", "read", "note", "post", "watch", "feedback"] }).ok, true);
});

test("each missing piece is one line with its fix, and loose commands are counted", () => {
  const cli = defineCli({
    name: "t",
    about: ["t"],
    commands: [
      defineCommand({ name: "send", summary: "", effect: "others", why: "optional", readOnly: true, args: [{ name: "to", description: "" }], flags: { x: { type: "boolean", description: "" } } }),
      defineCommand({ name: "old", summary: "Old.", effect: "private", loose: true }),
    ],
  });
  const r = lintCli(cli);
  assert.deepEqual(r.loose, ["old"]);
  assert.deepEqual(r.problems, [
    't send: has no summary. Fix: summary: "<what it does, in one line>".',
    't send: has no example. Fix: examples: ["t send ..."].',
    't send: reaches other people without a required --why. Fix: drop why: "optional".',
    't send: reaches other people with no preview for --dry-run. Fix: plan: (input) => outcome({ state: "planned", ... }).',
    't send: is a read that other people see. Fix: effect: "private", or drop readOnly.',
    't send: <to> has no description. Fix: { name: "to", description: "<what it is>" }.',
    't send: --x has no description. Fix: x: { description: "<what it does>" }.',
    't send: is declared with no run(), so another path executes it. Fix: move its code into run(input, ctx).',
    't old: is declared with no run(), so another path executes it. Fix: move its code into run(input, ctx).',
  ]);
  assert.equal(r.ok, false);
  const wide = defineCli({ name: "t", about: ["t"], commands: [defineCommand({ name: "a", summary: "x".repeat(120), effect: "private", examples: ["t a"] })] });
  assert.match(lintCli(wide).problems.join("\n"), /the overview has a line of \d+ columns/);
});

test("against the tool's own inventory: a registered command with no declaration, and a declaration with no command", () => {
  const r = lintCli(exampleCli, { inventory: ["rooms", "read", "note", "post", "watch", "feedback", "send-all"] });
  assert.deepEqual(r.undeclared, ["send-all"]);
  assert.match(r.problems[0]!, /^notes send-all: is registered but not declared, so it runs outside the kit\. Fix: defineCommand/);
  const s = lintCli(exampleCli, { inventory: ["rooms", "note", "post"] });
  assert.deepEqual(s.stale, ["read", "watch", "feedback"]);
  assert.equal(s.ok, false);
});

test("a tool with one command: its problems name the tool, and its example fix names no command word", () => {
  const bare = defineCli({ name: "ouro-x", about: ["x"], command: defineCommand({ name: "x", summary: "", effect: "others", args: [{ name: "a", description: "" }], run: () => 1 }) });
  assert.deepEqual(lintCli(bare).problems, [
    'ouro-x: has no summary. Fix: summary: "<what it does, in one line>".',
    'ouro-x: has no example. Fix: examples: ["ouro-x ..."].',
    "ouro-x: reaches other people with no preview for --dry-run. Fix: plan: (input) => outcome({ state: \"planned\", ... }).",
    'ouro-x: <a> has no description. Fix: { name: "a", description: "<what it is>" }.',
  ]);
  const ok = defineCli({ name: "ouro-x", about: ["x"], command: defineCommand({ name: "x", summary: "Does it.", effect: "private", examples: ["ouro-x a"], args: [{ name: "a", description: "A." }], run: () => 1 }) });
  assert.deepEqual(lintCli(ok, { inventory: ["x"] }), { typed: ["x"], loose: [], bypassed: [], undeclared: [], stale: [], problems: [], ok: true });
});

test("a default command has no word to name: its problems are the tool's, and the inventory checks only the words", () => {
  const check = defineCommand({ name: "check", summary: "", effect: "private", run: () => null });
  const merge = defineCommand({ name: "merge", summary: "Merges.", effect: "private", examples: ["t merge"], run: () => null });
  const cli = defineCli({ name: "t", about: [], command: check, commands: [merge] });
  const report = lintCli(cli, { inventory: ["merge"] });
  assert.deepEqual(report.problems, ['t: has no summary. Fix: summary: "<what it does, in one line>".', 't: has no example. Fix: examples: ["t ..."].']);
  assert.deepEqual([report.stale, report.undeclared], [[], []]);
  assert.deepEqual(lintCli(cli, { inventory: [] }).stale, ["merge"]);
});

test("a tool with one command keeps that command in the inventory check", () => {
  const one = defineCli({ name: "t", about: [], command: defineCommand({ name: "images", summary: "Images.", effect: "private", examples: ["t"], run: () => null }) });
  assert.deepEqual(lintCli(one, { inventory: [] }).stale, ["images"]);
  assert.deepEqual(lintCli(one, { inventory: ["images"] }).stale, []);
});
