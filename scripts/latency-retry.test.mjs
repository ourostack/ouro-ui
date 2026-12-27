import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { onlyStarvedRunner, run, unjudgedLine } from "./latency-retry.mjs";
import { scratchDir } from "./scratch.mjs";

const verdict = "Error: infrastructure: runner too slow to judge: probe 104 ms, steady";
const mark = (title) => `  ✘  1 [site-latency] › a.spec.ts:1:3 › ${title} (1.2s)`;
const entry = (number, title, ...errors) =>
  [`  ${number}) [site-latency] › a.spec.ts:1:3 › ${title} ────`, ...errors.flatMap((error) => ["", `    ${error}`, "", "    > 1 | expect(ok).toBe(true);", "        |            ^", "        at a.spec.ts:1:12"]), "", "    Error Context: test-results/error-context.md", ""].join("\n");
/** A Playwright list log: each test's mark, then the list of failures and the closing count. */
const log = (...failures) =>
  [...failures.map(([title]) => mark(title)), "", "", ...failures.map(([title, ...errors], index) => entry(index + 1, title, ...errors)), `  ${failures.length} failed`, ...failures.map(([title]) => `    [site-latency] › a.spec.ts:1:3 › ${title} ────`), "  3 passed (9.1s)", ""].join("\n");

const slow = log(["dive", verdict]);
const real = log(["dive", "Error: expected 120 to be less than 100"]);

test("only a log whose every failure is the runner-too-slow verdict counts as starved", () => {
  assert.equal(onlyStarvedRunner(slow), true);
  assert.equal(onlyStarvedRunner(log(["dive", verdict], ["depth", verdict])), true);
  assert.equal(onlyStarvedRunner(real), false);
  assert.equal(onlyStarvedRunner(log(["dive", verdict], ["depth", "Error: expected 120 to be less than 100"])), false);
  assert.equal(onlyStarvedRunner(""), false);
});

test("a repeated runner-too-slow verdict never stands in for another test's failure (#7151)", () => {
  const miss = "Error: expected 120 to be less than 100";
  assert.equal(onlyStarvedRunner(log(["dive", verdict, verdict], ["depth", miss])), false, "both in one test's entry");
  assert.equal(onlyStarvedRunner(`${verdict}\n${verdict}\n${log(["dive", verdict], ["depth", miss])}`), false, "printed as the tests ran");
  assert.equal(onlyStarvedRunner(["  ✘ a.spec.ts:1 › dive", verdict, verdict, "  ✘ b.spec.ts:2 › depth", miss].join("\n")), false, "the log of the issue");
});

test("a test that failed for more than the runner-too-slow verdict is a real failure", () => {
  assert.equal(onlyStarvedRunner(log(["dive", verdict, "Error: expected 120 to be less than 100"])), false);
  assert.equal(onlyStarvedRunner(log(["dive", "Error: expected 120 to be less than 100", verdict])), false);
  assert.equal(onlyStarvedRunner(log(["dive", verdict, "Test timeout of 120000ms exceeded."])), false);
  assert.equal(onlyStarvedRunner(log(["depth", "Error: depth: runner too loaded to judge: probe 104 ms, then 80 ms, then 104 ms"])), false, "a loaded runner is not a steady one (#6980)");
});

test("a failure the log leaves unexplained is never counted as the runner's", () => {
  const two = log(["dive", verdict], ["depth", verdict]);
  assert.equal(onlyStarvedRunner(two.replace(entry(2, "depth", verdict), "")), false, "a marked test with no entry");
  assert.equal(onlyStarvedRunner(two.replace(entry(2, "depth", verdict), entry(2, "dive", verdict))), false, "one test's entry twice");
  assert.equal(onlyStarvedRunner(two.replace(`${mark("depth")}\n`, "")), false, "an entry with no mark");
  assert.equal(onlyStarvedRunner(`${mark("sign")}\n${two}`), false, "a third marked test with no entry");
  assert.equal(onlyStarvedRunner(two.replace("  2 failed", "  3 failed")), false, "a closing count that differs");
  assert.equal(onlyStarvedRunner(two.replace("  2 failed", "")), false, "no closing count");
  for (const line of ["1 interrupted", "1 flaky", "1 error was not a part of any test, see above for details", "2 errors were not a part of any test, see above for details"]) {
    assert.equal(onlyStarvedRunner(two.replace("  3 passed", `  ${line}\n  3 passed`)), false, line);
  }
});

const loaded = "Error: depth: runner too loaded to judge: probe 104 ms, then 80 ms, then 104 ms";
const miss = "Error: depth p95 128 ms (≤ 104, 100 raw, at Event Timing's 8 ms step), median 96 ms";

/** Keeps what `run` says out of this job's own log, where GitHub would show its error line as this job's. */
const quiet = (t) => t.mock.method(console, "log", () => {});

test("a shard says its runner could not judge only when every failure is one of the harness's two verdicts of the runner (#6980)", () => {
  assert.equal(unjudgedLine(log(["depth", loaded], ["dive", verdict])), "Latency could not judge every control: depth: runner too loaded to judge: probe 104 ms, then 80 ms, then 104 ms | infrastructure: runner too slow to judge: probe 104 ms, steady. Run this job again on another runner.");
  assert.match(unjudgedLine(log(["depth", loaded])), /^Latency could not judge every control: depth: /);
  for (const failures of [[["depth", miss]], [["depth", loaded], ["dive", miss]], [["depth", loaded, miss]], [["depth", miss, loaded]], [["depth", loaded, "Test timeout of 120000ms exceeded."]]]) {
    assert.equal(unjudgedLine(log(...failures)), undefined, JSON.stringify(failures));
  }
  assert.equal(unjudgedLine(`${mark("sign")}\n${log(["depth", loaded])}`), undefined, "a marked test with no entry");
  assert.equal(unjudgedLine(""), undefined);
});

test("the shard still fails when it says so, and says it of its last measurement only", (t) => {
  const said = [];
  t.mock.method(console, "log", (line) => said.push(line));
  const lines = () => said.splice(0).filter((line) => line.startsWith("::error::"));
  const failed = (stdout) => ({ status: 1, stdout, stderr: "" });
  assert.equal(run("x", [], fake(failed(log(["depth", loaded]))).spawn), 1);
  assert.match(lines().join("\n"), /^::error::Latency could not judge every control: depth: [^\n]*$/);
  assert.equal(run("x", [], fake(failed(slow), failed(slow)).spawn), 1);
  assert.equal(lines().length, 1);
  assert.equal(run("x", [], fake(failed(slow), failed(real)).spawn), 1);
  assert.equal(run("x", [], fake(failed(slow), { status: 0, stdout: "", stderr: "" }).spawn), 0);
  assert.equal(run("x", [], fake(failed(real)).spawn), 1);
  assert.deepEqual(lines(), []);
});

const fake = (...outputs) => {
  const calls = [];
  const spawn = () => {
    calls.push(1);
    return outputs[calls.length - 1];
  };
  return { spawn, calls };
};

test("a starved verdict is measured once more, and a pass on the rerun passes", () => {
  const { spawn, calls } = fake({ status: 1, stdout: slow, stderr: "" }, { status: 0, stdout: "", stderr: "" });
  assert.equal(run("x", [], spawn), 0);
  assert.equal(calls.length, 2);
});

test("a real miss fails at once, and a starved verdict that repeats still fails", (t) => {
  quiet(t);
  const a = fake({ status: 1, stdout: real, stderr: "" });
  assert.equal(run("x", [], a.spawn), 1);
  assert.equal(a.calls.length, 1);
  const b = fake({ status: 1, stdout: slow, stderr: "" }, { status: 1, stdout: slow, stderr: "" });
  assert.equal(run("x", [], b.spawn), 1);
  assert.equal(b.calls.length, 2);
});

/** Runs the fixture's tests whose titles match in the Playwright this repository installs, in colour or not, then passes any rerun. */
function playwright(grep, color) {
  const cli = join(dirname(createRequire(import.meta.url).resolve("@playwright/test/package.json")), "cli.js");
  const config = fileURLToPath(new globalThis.URL("fixtures/latency-retry/playwright.config.mjs", import.meta.url));
  const env = { ...process.env, FORCE_COLOR: color, LATENCY_RETRY_OUTPUT: scratchDir("latency-retry-") };
  const outputs = [];
  const spawn = (command, args, options) => {
    outputs.push(outputs.length === 0 ? spawnSync(command, args, { ...options, env }) : { status: 0, stdout: "", stderr: "" });
    return outputs.at(-1);
  };
  const status = run(process.execPath, [cli, "test", "--config", config, "--grep", grep], spawn);
  return { status, outputs };
}

for (const color of ["0", "1"]) test(`Playwright's own log of runner-too-slow verdicts alone is measured once more, whatever else the tests print, FORCE_COLOR=${color}`, () => {
  const { status, outputs } = playwright("dive|lights|speed", color);
  assert.equal(outputs[0].stdout.includes("\u001b["), color === "1");
  assert.equal(outputs[0].status, 1);
  assert.match(stripVTControlCharacters(outputs[0].stdout), /^ {2}2 failed$/m);
  assert.equal(outputs.length, 2, outputs[0].stdout);
  assert.equal(status, 0);
});

test("Playwright's own log of a repeated verdict beside a real miss fails on the first run", () => {
  const { status, outputs } = playwright("dive|depth", "0");
  assert.match(stripVTControlCharacters(outputs[0].stdout), /^ {2}2 failed$/m);
  assert.equal(outputs.length, 1);
  assert.equal(status, 1);
});

test("Playwright's own log of a runner too loaded to judge is said to be the runner's, and not beside a real miss", (t) => {
  quiet(t);
  const only = playwright("dive|tank", "1");
  assert.equal(only.status, 1);
  assert.equal(only.outputs.length, 1);
  assert.match(unjudgedLine(only.outputs[0].stdout), /infrastructure: runner too slow to judge: .* \| tank: runner too loaded to judge: /);
  assert.equal(unjudgedLine(playwright("tank|depth", "0").outputs[0].stdout), undefined);
});
