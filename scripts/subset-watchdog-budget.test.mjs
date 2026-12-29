import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";
import { jobWatchdogSeconds, watchdogSeconds } from "./subset-watchdog-budget.mjs";

test("subset watchdog reserves evidence time from the job start, including setup", () => {
  const start = "2026-12-20T09:37:31Z";
  const at = (seconds) => Date.parse(start) + seconds * 1000;
  assert.equal(watchdogSeconds(start, at(0)), 660);
  assert.equal(watchdogSeconds(start, at(271)), 509);
  assert.equal(watchdogSeconds(start, at(271) + 1), 508);
  assert.equal(watchdogSeconds(start, at(779)), 1);
  assert.equal(watchdogSeconds(start, at(780)), 0);
  assert.equal(watchdogSeconds(start, at(900)), 0);
  assert.throws(() => watchdogSeconds("invalid", at(0)), /Invalid job start/);
  assert.throws(() => watchdogSeconds(start, at(-1)), /Invalid job start/);
});

test("subset watchdog reads the exact job and fails closed on missing timing or API errors", async () => {
  const start = "2026-12-20T09:37:31Z";
  const options = {
    apiUrl: "https://api.github.com",
    repository: "owner/repo",
    jobId: "123",
    token: "test",
    now: () => Date.parse(start) + 271_000,
  };
  const fetchJob = async (url, request) => {
    assert.equal(url, "https://api.github.com/repos/owner/repo/actions/jobs/123");
    assert.equal(request.headers.Authorization, ["Bearer", options.token].join(" "));
    return { ok: true, json: async () => ({ started_at: start }) };
  };
  assert.equal(await jobWatchdogSeconds({ ...options, fetchJob }), 509);
  await assert.rejects(jobWatchdogSeconds({ ...options, fetchJob: async () => ({ ok: false, status: 403 }) }), /403/);
  await assert.rejects(jobWatchdogSeconds({ ...options, fetchJob: async () => ({ ok: true, json: async () => ({}) }) }), /Invalid job start/);
  await assert.rejects(jobWatchdogSeconds({ ...options, now: () => Date.parse(start) + 780_000, fetchJob }), /No coverage time remains/);
  await assert.rejects(jobWatchdogSeconds({ ...options, jobId: "", fetchJob }), /Missing job API configuration/);
});

test("subset watchdog writes an uploadable report when the job start is unavailable", () => {
  const temp = scratchDir("subset-watchdog-");
  const result = spawnSync(process.execPath, ["scripts/subset-watchdog-budget.mjs"], {
    encoding: "utf8",
    env: sandboxEnv({ RUNNER_TEMP: temp }),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing job API configuration/);
  assert.match(readFileSync(join(temp, "watchdog/report.txt"), "utf8"), /Missing job API configuration/);
});
