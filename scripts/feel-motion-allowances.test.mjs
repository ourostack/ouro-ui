import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { layoutAllowances } from "../feel/layout-allowed.mts";
import { scratchDir } from "./scratch.mjs";

// Run the real supervisor and forks. Only the page and probe are stand-ins, with one story and no controls.
function sweep(args, input = "current") {
  const dir = scratchDir("motion-allowances-");
  for (const folder of ["feel", "scripts", "node_modules/playwright", "registry/ouro/components/ouro/tooltip", "probe", "page"]) {
    mkdirSync(join(dir, folder), { recursive: true });
  }
  for (const file of ["motion.mts", "motion-workers.mts", "motion-modes.mts"]) copyFileSync(`feel/${file}`, join(dir, "feel", file));
  const tooltip = "registry/ouro/components/ouro/tooltip/tooltip.tsx";
  copyFileSync(tooltip, join(dir, tooltip));
  copyFileSync("scripts/chromium-launch.mjs", join(dir, "scripts/chromium-launch.mjs"));
  writeFileSync(join(dir, "probe/ouro-feel-probe.js"), "");
  writeFileSync(join(dir, "feel/engines.mts"), `export const work = process.cwd(); export function buildAll() { throw new Error("unexpected build"); }`);
  writeFileSync(join(dir, "feel/layout-allowed.mts"), `
    import { appendFileSync } from "node:fs";
    import { layoutAllowances as read } from "${pathToFileURL("feel/layout-allowed.mts")}";
    export function layoutAllowances(root) {
      appendFileSync("reads", "read\\n");
      return read(${input === "current" ? JSON.stringify(process.cwd()) : "root"});
    }
  `);
  if (input === "invalid") writeFileSync(join(dir, "scripts/layout-animation-allowed.json"), JSON.stringify({ "bad.ts": { "h-auto": "bad property" } }));
  writeFileSync(join(dir, "node_modules/playwright/package.json"), JSON.stringify({ type: "module", exports: "./index.js" }));
  writeFileSync(join(dir, "node_modules/playwright/index.js"), `
    import { appendFileSync } from "node:fs";
    const page = {
      addInitScript(_, allowed) { appendFileSync("maps", JSON.stringify([process.pid, allowed]) + "\\n"); },
      goto() {}, on() {}, off() {}, emulateMedia() {}, mouse: { move() {} }, waitForTimeout() {}, evaluate() {}, async close() {}
    };
    export const webkit = { name: () => "webkit", launch: () => ({ version: () => "test", newPage: () => page, close() {} }) };
    export const chromium = webkit;
  `);
  writeFileSync(join(dir, "feel/service.mts"), `
    export function serveWithProbe() {
      const replies = { info: { stories: ["button/Example"] }, prepare: {}, finish: { settled: true, measures: { motionReduced: 0, motionSettleJumps: 0 } } };
      return { hello() {}, close() {}, send: ({ name }) => ({ ok: true, value: replies[name] ?? [] }) };
    }
  `);
  const run = spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--reuse-build", "--gate", "motionReduced", "--gate", "motionSettleJumps", ...args], {
    cwd: dir, encoding: "utf8", timeout: 15_000,
  });
  assert.ifError(run.error);
  return { dir, run };
}

test("motion discovery validates the registry once and gives each isolated pass the same allowances", () => {
  const expected = layoutAllowances(process.cwd());
  for (const [args, pages] of [[["--workers", "2"], 3], [["--workers", "1"], 2], [["--internal-story", "--story", "button/Example"], 1]]) {
    const { dir, run } = sweep(args);
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.equal(readFileSync(join(dir, "reads"), "utf8"), "read\n");
    const maps = readFileSync(join(dir, "maps"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(maps.length, pages);
    assert.equal(new Set(maps.map(([pid]) => pid)).size, pages);
    for (const [, allowed] of maps) assert.deepEqual(allowed, expected);
    if (pages > 1) {
      const report = JSON.parse(readFileSync(join(dir, "motion/motion-report.json"), "utf8"));
      assert.deepEqual(report.attempts.map((a) => `${a.motion} ${a.interaction}`), ["normal exercise", "normal frequent", "reduced exercise", "reduced frequent"]);
    }
  }
});

test("motion discovery fails before starting stories on missing or invalid layout allowances", () => {
  for (const [input, reason] of [["missing", /ENOENT.*layout-animation-allowed/], ["invalid", /h-auto.*names no transition/]]) {
    const { dir, run } = sweep(["--workers", "2"], input);
    assert.equal(run.status, 1);
    assert.match(run.stderr, reason);
    const report = JSON.parse(readFileSync(join(dir, "motion/motion-report.json"), "utf8"));
    assert.equal(report.pass, false);
    assert.deepEqual(report.attempts, []);
  }
});
