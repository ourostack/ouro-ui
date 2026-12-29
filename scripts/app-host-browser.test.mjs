/* global AbortController, AbortSignal */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { chromium } from "playwright";
import { drivesBrowser } from "./shard.mjs";
import { scriptTestFiles } from "./script-tests.mjs";
import { testImpact } from "./test-impact.mjs";

test("app host browser tests are selected for browser scripts and host-only changes", () => {
  assert.ok(scriptTestFiles().includes("scripts/app-host-browser.test.mjs"));
  assert.ok(drivesBrowser("scripts/app-host-browser.test.mjs"));
  assert.equal(testImpact(["registry/ouro/lib/ouro/app-host-browser.ts"]).full, true);
  assert.equal(testImpact(["registry/ouro/lib/ouro/app-host-runtime.ts"]).full, true);
});

// Playwright starts its server and browser in process groups of their own, so a stop goes by parent, not by group.
function killTree(root) {
  const { stdout } = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" });
  const processes = stdout.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const tree = [root];
  for (const parent of tree) for (const [pid, ppid] of processes) if (ppid === parent) tree.push(pid);
  for (const pid of tree) {
    try { process.kill(pid, "SIGKILL"); } catch { /* Already gone. */ }
  }
}

async function run(args, signal, env = {}) {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const stop = () => killTree(child.pid);
  signal.addEventListener("abort", stop, { once: true });
  process.once("exit", stop);
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => { output += text; });
  try {
    const [status] = await once(child, "close");
    return { status, output };
  } finally {
    signal.removeEventListener("abort", stop);
    process.removeListener("exit", stop);
  }
}

test("stopping the app host browser run ends a grandchild in a process group of its own", { timeout: 30_000 }, async (t) => {
  const grandchild = `setInterval(() => "app-host-${process.pid}", 1000)`;
  const child = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { detached: true, stdio: ["ignore", "inherit", "inherit"] })`;
  const controller = new AbortController();
  t.signal.addEventListener("abort", () => controller.abort());
  const running = run(["-e", child], controller.signal);
  const pid = await t.waitFor(() => {
    const { stdout } = spawnSync("ps", ["-A", "-o", "pid=,args="], { encoding: "utf8" });
    const line = stdout.split("\n").find((text) => text.includes(`-e ${grandchild}`));
    assert.ok(line);
    return Number.parseInt(line, 10);
  }, { timeout: 20_000 });
  controller.abort();
  // The run ends only when the grandchild has let go of its output.
  assert.equal((await running).status, null);
  await t.waitFor(() => {
    const { stdout } = spawnSync("ps", ["-p", String(pid), "-o", "stat="], { encoding: "utf8" });
    const state = stdout.trim();
    assert.ok(!state || state.startsWith("Z"), `grandchild ${pid} is still running (${state})`);
  }, { timeout: 5_000 });
});

test("app host runs storage and lock cases in Chromium", { timeout: 120_000 }, async (t) => {
  const { status, output } = await run(
    ["node_modules/@playwright/test/cli.js", "test", "--config", "playwright.app-host.config.ts", "--reporter=line"],
    AbortSignal.any([t.signal, AbortSignal.timeout(105_000)]),
    { OURO_CHROMIUM: process.env.OURO_CHROMIUM ?? chromium.executablePath() },
  );
  assert.equal(status, 0, output);
});
