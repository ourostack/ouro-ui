import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { layoutAllowances } from "../feel/layout-allowed.mts";
import { scratchDir } from "./scratch.mjs";

// Run the real supervisor and forks. Only the page and probe are stand-ins, with no controls.
function fixture({ input = "sample", fault = "", stories = ["button/Example"] } = {}) {
  const dir = scratchDir("motion-allowances-");
  for (const folder of ["feel", "scripts", "node_modules/playwright", "registry/ouro/components/ouro/tooltip", "probe", "page"]) {
    mkdirSync(join(dir, folder), { recursive: true });
  }
  for (const file of ["motion.mts", "motion-workers.mts", "motion-modes.mts"]) copyFileSync(`feel/${file}`, join(dir, "feel", file));
  const tooltip = "registry/ouro/components/ouro/tooltip/tooltip.tsx";
  copyFileSync(tooltip, join(dir, tooltip));
  copyFileSync("scripts/chromium-launch.mjs", join(dir, "scripts/chromium-launch.mjs"));
  writeFileSync(join(dir, "probe/ouro-feel-probe.js"), "");
  writeFileSync(join(dir, "feel/engines.mts"), `
    export const work = process.cwd();
    export function buildAll() { throw new Error("unexpected build"); }
    ${fault}
  `);
  writeFileSync(join(dir, "feel/layout-allowed.mts"), `
    import { appendFileSync } from "node:fs";
    import { layoutAllowances as read } from "${pathToFileURL("feel/layout-allowed.mts")}";
    export function layoutAllowances(root) {
      appendFileSync("reads", "read\\n");
      return read(${input === "current" ? JSON.stringify(process.cwd()) : "root"});
    }
  `);
  if (input === "sample") writeFileSync(join(dir, "scripts/layout-animation-allowed.json"), "{}");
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
      const replies = { info: { stories: ${JSON.stringify(stories)} }, prepare: {}, finish: { settled: true, measures: { motionReduced: 0, motionSettleJumps: 0 } } };
      return { hello() {}, close() {}, send({ name, args }) {
        if (name === "prepare" && args[0] === "button/Partial" && process.argv.includes("reduced")) return { ok: false, error: "failed to prepare" };
        return { ok: true, value: replies[name] ?? [] };
      } };
    }
  `);
  return dir;
}

const gates = ["--gate", "motionReduced", "--gate", "motionSettleJumps"];
const mapsOf = (dir) => readFileSync(join(dir, "maps"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
function sweep(args, options) {
  const dir = fixture(options);
  const run = spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--reuse-build", ...gates, ...args], {
    cwd: dir, encoding: "utf8", timeout: 15_000, env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
  });
  assert.ifError(run.error);
  const report = args.includes("--internal-story") ? undefined : JSON.parse(readFileSync(join(dir, "motion/motion-report.json"), "utf8"));
  return { dir, run, report };
}

test("motion discovery validates the registry once and gives each isolated pass the same allowances", () => {
  const expected = layoutAllowances(process.cwd());
  for (const [args, pages] of [[["--workers", "2"], 3], [["--workers", "1"], 2], [["--internal-story", "--story", "button/Example"], 1]]) {
    const { dir, run, report } = sweep(args, { input: "current" });
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.equal(readFileSync(join(dir, "reads"), "utf8"), "read\n");
    const maps = mapsOf(dir);
    assert.equal(maps.length, pages);
    assert.equal(new Set(maps.map(([pid]) => pid)).size, pages);
    for (const [, allowed] of maps) assert.deepEqual(allowed, expected);
    if (pages > 1) {
      assert.deepEqual(report.attempts.map((a) => `${a.motion} ${a.interaction}`), ["normal exercise", "normal frequent", "reduced exercise", "reduced frequent"]);
    }
  }
});

test("a fork receives its allowances once even when it opens two pages", async () => {
  const dir = fixture({ stories: ["button/Example", "button/Other"] });
  const child = fork(join(dir, "feel/motion.mts"), ["--internal-story", "--internal-allowances", "--workers", "2", "--engine", "webkit", ...gates], {
    cwd: dir, timeout: 10_000, stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const allowed = { button: ["height"] };
  child.send(allowed);
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  assert.deepEqual(mapsOf(dir), [[child.pid, allowed], [child.pid, allowed]]);
  assert.equal(existsSync(join(dir, "reads")), false);
});

test("motion discovery fails before starting stories on missing or invalid layout allowances", () => {
  for (const [input, reason] of [["missing", /ENOENT.*layout-animation-allowed/], ["invalid", /h-auto.*names no transition/]]) {
    const { run, report } = sweep(["--workers", "2"], { input });
    assert.equal(run.status, 1);
    assert.match(run.stderr, reason);
    assert.equal(report.pass, false);
    assert.deepEqual(report.attempts, []);
  }
});

test("a missing or malformed discovery map leaves the engine unmeasured without starting stories", () => {
  for (const allowed of [undefined, { button: [false] }]) {
    const { run, report } = sweep([], { fault: `
      if (process.argv.includes("--internal-discover")) {
        const send = process.send.bind(process);
        process.send = (message) => send({ ...message, allowed: ${JSON.stringify(allowed)} });
      }
    ` });
    assert.match(run.stderr, /no valid layout allowances/);
    assert.equal(run.status, 1, run.stderr + run.stdout);
    assert.equal(report.pass, false);
    assert.deepEqual(report.available, [{ engine: "webkit", stories: 0 }]);
    assert.deepEqual(report.selected, []);
    assert.deepEqual(report.attempts, []);
  }
});

test("a failed allowance handoff fails the sweep but keeps the other pass and sibling story", () => {
  for (const [fault, reason] of [
    ["child.send = () => send({ button: [false] })", /invalid.*layout allowances/i],
    ["child.disconnect()", /channel closed/i],
    ["child.send = () => child.disconnect()", /missing.*layout allowances/i],
    ["child.send = () => true", /timed out after 3 seconds/],
  ]) {
    const { dir, run, report } = sweep(["--workers", "2", "--story-timeout", "3"], { stories: ["button/Example", "button/Other"], fault: `
      import children from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      const fork = children.fork;
      children.fork = (file, args, options) => {
        const child = fork(file, args, options);
        if (args.includes("reduced") && args.includes("button/Example")) {
          const send = child.send.bind(child);
          ${fault};
        }
        return child;
      };
      syncBuiltinESMExports();
    ` });
    assert.equal(run.status, 1, run.stderr + run.stdout);
    assert.equal(report.pass, false);
    assert.deepEqual(report.attempts.slice(0, 3).map((a) => [a.motion, !!a.result]), [["normal", true], ["normal", true], ["reduced", false]]);
    assert.match(report.attempts[2].error, reason);
    assert.equal(report.attempts.filter((a) => a.story === "button/Other" && a.result).length, 4);
    assert.equal(readFileSync(join(dir, "reads"), "utf8"), "read\n");
  }
});

test("after receipt a story error still allows its sibling to prove the component", () => {
  const { run, report } = sweep(["--workers", "2"], { stories: ["button/Partial", "button/Other"] });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.equal(report.pass, true);
  assert.deepEqual(report.unproven[0].partial, [{ story: "button/Partial", missing: ["reduced"] }]);
});
