import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { webkit } from "playwright";
import { delta, moves } from "../feel/transition-check.ts";
import { findings, judge } from "../feel/settled-known.mts";
import { scratchDir } from "./scratch.mjs";

const box = (x, y, width, height) => ({ x, y, width, height });

test("settled stillness: a box that changes by half a pixel or more is a move, and less is rounding", () => {
  assert.equal(delta(box(0, 0, 10, 10), box(0.4, 0, 10, 10.2)), undefined);
  assert.deepEqual(delta(box(0, 0, 10, 10), box(0, 16, 10, 10)), { dx: 0, dy: 16, dw: 0, dh: 0 });
  assert.deepEqual(delta(box(0, 0, 10, 10), box(0, 0, 10, 26)), { dx: 0, dy: 0, dw: 0, dh: 16 });
});

test("settled stillness: an element that appeared or went between two frames is not a move", () => {
  const a = {};
  const b = {};
  const before = new Map([[a, box(0, 0, 5, 5)]]);
  const after = new Map([[b, box(0, 9, 5, 5)]]);
  assert.deepEqual(moves(before, after, 1, 16, () => "x"), []);
  assert.deepEqual(moves(before, new Map([[a, box(0, 16, 5, 5)]]), 2, 33, () => "a"), [{ element: "a", frame: 2, atMs: 33, dx: 0, dy: 16, dw: 0, dh: 0 }]);
});

test("settled stillness: a moved element's moved ancestor is the finding, and a listed finding passes while a stale entry fails", () => {
  const move = (element, dy) => ({ element, frame: 1, atMs: 17, dx: 0, dy, dw: 0, dh: 0 });
  const found = findings("webkit", { story: "a/B", interaction: "click", target: "button:0", moves: [move("div:0", 16), move("div:0>p:1", 16), move("div:0>p:1", 16)] });
  assert.deepEqual(found.map((f) => [f.element, f.moves]), [["div:0", 1]]);
  const entry = { story: "a/B", element: "div:0", reason: "r", issue: 1 };
  assert.equal(judge([entry], found, [{ engine: "webkit", story: "a/B" }]).fresh.length, 0);
  assert.equal(judge([], found, []).fresh.length, 1);
  assert.equal(judge([entry], [], [{ engine: "webkit", story: "a/B" }]).stale.length, 1);
  assert.equal(judge([{ ...entry, sometimes: true }], [], [{ engine: "webkit", story: "a/B" }]).stale.length, 0);
});

test("Ouro Feel's settled check reports a group that snaps after its motion ends, and passes the same group without the snap", async () => {
  assert.ok(existsSync(webkit.executablePath()), `Playwright's WebKit is not installed at ${webkit.executablePath()}: run pnpm exec playwright install webkit.`);
  const out = scratchDir("feel-settled-");
  const none = join(scratchDir("feel-settled-known-"), "known.json");
  writeFileSync(none, JSON.stringify({ known: [] }));
  // Its own build folder, as feel-stability.test.mjs does: buildAll empties the probe folder, and feel-corners.test.mjs may be loading that probe in the same shard.
  const work = `feel-settled-test-work-${process.pid}`;
  const run = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["feel/settled.mts", "--fixtures", "--out", out, "--known", none], { env: { ...process.env, OURO_FEEL_WORK: work } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (status) => resolve({ status, output }));
  }).finally(() => rmSync(work, { recursive: true, force: true }));
  assert.equal(run.status, 1, run.output);
  const report = JSON.parse(readFileSync(join(out, "settled-report.json"), "utf8"));
  const snaps = report.fresh.filter((f) => f.story === "feel-fixture/Snaps");
  assert.ok(snaps.length >= 2, "the snapping group is reported in each engine");
  assert.ok(snaps.every((f) => Math.abs(f.dh + f.dy) === 16), "by the 16 pixels it snapped");
  assert.deepEqual(report.fresh.filter((f) => f.story === "feel-fixture/Settles"), [], "the same group without the snap is clean");
});
