import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";
import { serveWithProbe } from "../feel/service.mts";

function sweep(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["feel/motion.mts", ...args], { env: { ...process.env, FEEL_VERBOSE: "1", OURO_FEEL_WORK: scratchDir("feel-motion-work-") } });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
}

test("closing the Feel service rejects pending and future bridge calls", async () => {
  const service = await serveWithProbe(".", "registry/ouro/feel/ouro-feel-probe.js");
  const hello = service.hello();
  const queued = service.send({ type: "call", name: "queued", args: [] });
  const next = await globalThis.fetch(`${service.url}ouro-feel/next`);
  assert.equal((await next.json()).name, "queued");
  const undelivered = service.send({ type: "call", name: "undelivered", args: [] });
  const rejected = Promise.all([
    assert.rejects(hello, /service is closed/),
    assert.rejects(queued, /service is closed/),
    assert.rejects(undelivered, /service is closed/),
  ]);
  service.close();
  service.close();
  await rejected;
  await assert.rejects(service.hello(), /service is closed/);
  await assert.rejects(service.send({ type: "call", name: "later", args: [] }), /service is closed/);
});

test("interrupting the motion worker supervisor kills every worker and descendant", { timeout: 20_000, skip: process.platform === "win32" }, async () => {
  const worker = `
    const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    console.log(JSON.stringify({ worker: process.pid, descendant: child.pid }));
    setInterval(() => {}, 1000);
  `;
  const supervisor = `
    import { spawn } from "node:child_process";
    import { motionWorkers } from "./feel/motion-workers.mts";
    const workers = motionWorkers();
    for (let i = 0; i < 2; i++) {
      const child = spawn(process.execPath, ["-e", ${JSON.stringify(worker)}], { detached: true, stdio: ["ignore", "pipe", "inherit"] });
      workers.track(child);
      child.stdout.pipe(process.stdout);
    }
  `;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const parent = spawn(process.execPath, ["--input-type=module", "-e", supervisor], { stdio: ["ignore", "pipe", "pipe"] });
    const groups = [];
    let output = "";
    let errors = "";
    parent.stderr.on("data", (chunk) => { errors += chunk; });
    const exited = new Promise((resolve) => parent.once("exit", (code, exitSignal) => resolve({ code, exitSignal })));
    try {
      await new Promise((resolve, reject) => {
        parent.once("error", reject);
        parent.once("exit", () => { if (groups.length < 2) reject(new Error(`supervisor exited early: ${errors}`)); });
        parent.stdout.on("data", (chunk) => {
          output += chunk;
          const lines = output.split("\n");
          output = lines.pop();
          for (const line of lines) groups.push(JSON.parse(line));
          if (groups.length === 2) resolve();
        });
      });
      const before = spawnSync("ps", ["-eo", "pid=,pgid=,stat="], { encoding: "utf8" });
      assert.equal(before.status, 0, before.stderr);
      for (const { worker: pid, descendant } of groups) {
        assert.ok(before.stdout.split("\n").some((line) => {
          const [processId, group, state] = line.trim().split(/\s+/);
          return Number(processId) === descendant && Number(group) === pid && !state?.startsWith("Z");
        }), `worker ${pid} has no live descendant ${descendant}`);
      }
      parent.kill(signal);
      const result = await exited;
      assert.equal(result.code, 128 + { SIGINT: 2, SIGTERM: 15, SIGHUP: 1 }[signal], errors);
      const deadline = Date.now() + 5000;
      while (true) {
        const ps = spawnSync("ps", ["-eo", "pid=,pgid=,stat="], { encoding: "utf8" });
        assert.equal(ps.status, 0, ps.stderr);
        const alive = ps.stdout.split("\n").filter((line) => {
          const [, group, state] = line.trim().split(/\s+/);
          return groups.some((item) => String(item.worker) === group) && !state?.startsWith("Z");
        });
        if (!alive.length) break;
        assert.ok(Date.now() < deadline, `${signal} left processes alive: ${alive.join(", ")}`);
        await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
      }
    } finally {
      parent.kill("SIGKILL");
      for (const { worker: pid } of groups) {
        try { process.kill(-pid, "SIGKILL"); } catch { /* Already gone. */ }
      }
    }
  }
});

test("motion sweep abandons a stalled story and measures the next in both engines", { timeout: 180_000 }, async () => {
  const out = `feel-timeout-test-${process.pid}`;
  // Each story runs in a new process, and its deadline includes starting that and a browser. A healthy story measures for about
  // 4.4 seconds, and in WebKit it took 5.1 alone and up to 6.4 beside this shard's other files, so 8 failed healthy ones (#7648).
  // A stalled story never ends, so it is still caught.
  mkdirSync(out);
  try {
    const run = await sweep([
      "--engine", "chromium", "--engine", "webkit", "--fixtures",
      "--story", "feel-timeout-fixture/StalledFrame", "--story", "feel-timeout-fixture/StalledRender", "--story", "feel-fixture/Static",
      "--story-timeout", "20", "--out", out,
    ]);
    assert.equal(run.status, 1, run.output);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const engine of ["chromium", "webkit"]) {
      for (const story of ["StalledFrame", "StalledRender"]) {
        const stalled = report.attempts.filter((a) => a.engine === engine && a.story === `feel-timeout-fixture/${story}`);
        assert.equal(stalled.length, 1, run.output);
        assert.match(stalled[0].error, /story timed out.*unmeasured/);
        assert.equal(stalled[0].result, undefined);
      }
      for (const measure of Object.values(report.components[engine]["feel-timeout-fixture"])) {
        assert.equal(measure.unmeasuredStories, 2);
      }
      const following = report.attempts.filter((a) => a.engine === engine && a.story === "feel-fixture/Static" && a.interaction === "exercise");
      assert.equal(following.length, 2, run.output);
      assert.ok(following.every((a) => a.result && !a.error), run.output);
    }
    assert.match(readFileSync(`${out}/motion-report.md`, "utf8"), /story timed out/);
    if (process.platform === "linux") {
      const groups = [...run.output.matchAll(/terminated worker group (\d+)/g)].map((match) => match[1]);
      assert.equal(groups.length, 4, run.output);
      const processes = spawnSync("ps", ["-eo", "pgid=,stat="], { encoding: "utf8" });
      assert.equal(processes.status, 0, processes.stderr);
      for (const line of processes.stdout.split("\n")) {
        const [group, state] = line.trim().split(/\s+/);
        assert.ok(!groups.includes(group) || state?.startsWith("Z"), `worker group still running: ${line}`);
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("with two workers a story's motion passes run side by side under one deadline, and only a pass it cuts off is unmeasured", { timeout: 180_000 }, async () => {
  const out = scratchDir("feel-motion-split-");
  // The deadline includes launching two browsers, and the normal pass has to finish inside it: 8 seconds was too short on a busy runner.
  const seconds = 20;
  try {
    const run = await sweep([
      "--engine", "chromium", "--fixtures", "--workers", "2",
      "--story", "feel-timeout-fixture/StalledFrame", "--story", "feel-timeout-fixture/StalledReduced", "--story", "feel-fixture/Static",
      "--story-timeout", String(seconds), "--out", out,
    ]);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const of = (story) => report.attempts.filter((a) => a.story === story);
    // A story both passes stall: each pass reaches the one deadline in its own worker, and each is unmeasured.
    const stalled = of("feel-timeout-fixture/StalledFrame");
    assert.deepEqual(stalled.map((a) => a.motion).sort(), ["normal", "reduced"], run.output);
    for (const attempt of stalled) {
      assert.match(attempt.error, new RegExp(`story timed out after ${seconds} seconds; all its ${attempt.motion} motion measures are unmeasured`));
      assert.equal(attempt.result, undefined);
    }
    // A story only its reduced pass stalls: the normal pass keeps what it measured, and only the reduced pass is unmeasured.
    const half = of("feel-timeout-fixture/StalledReduced");
    const normal = half.filter((a) => a.motion === "normal");
    assert.deepEqual(normal.map((a) => a.interaction).sort(), ["exercise", "frequent"], run.output);
    assert.ok(normal.every((a) => a.result && !a.error), JSON.stringify(normal));
    const reduced = half.filter((a) => a.motion === "reduced");
    assert.equal(reduced.length, 1, run.output);
    assert.match(reduced[0].error, new RegExp(`story timed out after ${seconds} seconds; all its reduced motion measures are unmeasured`));
    const following = of("feel-fixture/Static");
    assert.equal(following.length, 4, run.output);
    assert.ok(following.every((a) => a.result && !a.error), run.output);
    if (process.platform === "linux") assert.equal([...run.output.matchAll(/terminated worker group (\d+)/g)].length, 3, run.output);
    // Three workers keep each story whole in one worker: one unmeasured story, not one per pass.
    const whole = await sweep(["--engine", "chromium", "--fixtures", "--workers", "3", "--story", "feel-timeout-fixture/StalledFrame", "--story-timeout", "8", "--out", out]);
    const wholeReport = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(wholeReport.attempts.filter((a) => a.story === "feel-timeout-fixture/StalledFrame").length, 1, whole.output);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("motion sweep bounds startup and still writes a report for both engines", { timeout: 90_000 }, async () => {
  const out = `feel-startup-test-${process.pid}`;
  mkdirSync(out);
  try {
    const run = await sweep(["--engine", "chromium", "--engine", "webkit", "--story-timeout", "0.001", "--out", out]);
    assert.equal(run.status, 1, run.output);
    assert.match(run.output, /chromium: worker startup or discovery timed out/);
    assert.match(run.output, /webkit: worker startup or discovery timed out/);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.deepEqual(report.available, [{ engine: "chromium", stories: 0 }, { engine: "webkit", stories: 0 }]);
    assert.equal(report.pass, false);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
