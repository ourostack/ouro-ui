import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  isAmbiguousReleaseNotFound,
  isRateLimitText,
  rateLimitExhausted,
  readLimits,
  waitSecondsFor,
  withReleaseApi,
} from "./release-api.mjs";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("release-api passes a successful gh call straight through with exact bytes and zero rate-limit checks", async () => {
  let limitReads = 0;
  const result = await withReleaseApi({
    args: ["release", "view", "v1.0.0", "--json", "tagName"],
    run: async () => ({ status: 0, stdout: '{"tagName":"v1.0.0"}\n', stderr: "" }),
    readRateLimit: async () => {
      limitReads += 1;
      return {};
    },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.toString("utf8"), '{"tagName":"v1.0.0"}\n');
  assert.equal(limitReads, 0);
});

test("a rate-limited Release call waits until the core reset plus buffer, then returns the successful retry (#5189)", async () => {
  const slept = [];
  const logs = [];
  let calls = 0;
  const nowMs = 1_700_000_000_000;
  const reset = 1_700_000_045;
  const result = await withReleaseApi({
    args: ["workflow", "run", "docs-pin.yml", "--ref", "main"],
    run: async () => {
      calls += 1;
      if (calls === 1) return { status: 1, stdout: "", stderr: "HTTP 403: API rate limit exceeded for installation\n" };
      return { status: 0, stdout: "dispatched\n", stderr: "" };
    },
    readRateLimit: async () => ({ resources: { core: { remaining: 0, reset }, graphql: { remaining: 5000, reset } } }),
    sleep: async (seconds) => slept.push(seconds),
    now: () => nowMs,
    log: (line) => logs.push(line),
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.toString("utf8"), "dispatched\n");
  assert.deepEqual(slept, [47]);
  assert.match(logs[0], /::warning title=Release API rate limit::.*waiting 47s/);
});

test("gh release reporting 'release not found' while quota is zero is treated as a rate limit and retried after reset (#5189)", async () => {
  const slept = [];
  let calls = 0;
  const nowMs = 1_700_000_000_000;
  const reset = 1_700_000_020;
  const result = await withReleaseApi({
    args: ["release", "view", "v1.3.842", "--json", "publishedAt"],
    run: async () => {
      calls += 1;
      if (calls === 1) return { status: 1, stdout: "", stderr: "release not found\n" };
      return { status: 0, stdout: '{"publishedAt":"2026-12-04T09:27:00Z"}\n', stderr: "" };
    },
    readRateLimit: async () => ({ resources: { core: { remaining: 0, reset }, graphql: { remaining: 100, reset } } }),
    sleep: async (seconds) => slept.push(seconds),
    now: () => nowMs,
    log: () => {},
  });
  assert.equal(result.status, 0);
  assert.equal(calls, 2);
  assert.deepEqual(slept, [22]);
  assert.equal(result.stdout.toString("utf8"), '{"publishedAt":"2026-12-04T09:27:00Z"}\n');
});

test("a genuine 'release not found' with remaining quota returns immediately without retrying (#5189)", async () => {
  const slept = [];
  let calls = 0;
  const result = await withReleaseApi({
    args: ["release", "view", "v9.9.9", "--json", "tagName"],
    run: async () => {
      calls += 1;
      return { status: 1, stdout: "", stderr: "release not found\n" };
    },
    readRateLimit: async () => ({ resources: { core: { remaining: 800, reset: 1_700_003_600 }, graphql: { remaining: 4900, reset: 1_700_003_600 } } }),
    sleep: async (seconds) => slept.push(seconds),
    log: () => {},
  });
  assert.equal(result.status, 1);
  assert.equal(calls, 1);
  assert.deepEqual(slept, []);
  assert.equal(result.stderr.toString("utf8"), "release not found\n");
});

test("an unverified or unwaited 'release not found' never echoes 'release not found' back to tag cleanup (#5189)", async () => {
  const unreadable = await withReleaseApi({
    args: ["release", "view", "v1.3.842", "--json", "tagName"],
    run: async () => ({ status: 1, stdout: "", stderr: "release not found\n" }),
    readRateLimit: async () => {
      throw new Error("HTTP 502");
    },
    log: () => {},
  });
  assert.equal(unreadable.status, 1);
  assert.doesNotMatch(unreadable.stderr.toString("utf8"), /release not found/i);

  const tooLong = await withReleaseApi({
    args: ["release", "upload", "v1.3.842", "registry.json"],
    run: async () => ({ status: 1, stdout: "", stderr: "release not found\n" }),
    readRateLimit: async () => ({ resources: { core: { remaining: 0, reset: 1_700_003_600 } } }),
    now: () => 1_700_000_000_000,
    maxWaitSeconds: 60,
    log: () => {},
  });
  assert.equal(tooLong.status, 1);
  assert.doesNotMatch(tooLong.stderr.toString("utf8"), /release not found/i);
  assert.match(tooLong.stderr.toString("utf8"), /rate limit exhausted/);
});

test("readLimits goes by the lower of GitHub's two core counts, with its reset, and throws when it cannot read the second", async () => {
  const gh = (core, runs) => async (args) => {
    if (args[1] === "rate_limit") return { status: 0, stdout: JSON.stringify({ resources: { core, graphql: { remaining: 5000, reset: 9 } } }), stderr: "" };
    assert.deepEqual(args, ["api", "--include", "repos/o/r/actions/runs?per_page=1"]);
    return runs;
  };
  const refused = { status: 1, stdout: "HTTP/2.0 403 Forbidden\r\nX-Ratelimit-Remaining: 0\r\nX-Ratelimit-Reset: 222\r\n\r\n{}", stderr: "HTTP 403" };
  assert.deepEqual(rateLimitExhausted(await readLimits(gh({ remaining: 900, reset: 111 }, refused), "o/r")), { resource: "core", reset: 222 });
  assert.deepEqual(rateLimitExhausted(await readLimits(gh({ remaining: 0, reset: 111 }, refused), "o/r")), { resource: "core", reset: 111 });
  const plenty = { status: 0, stdout: "HTTP/2.0 200 OK\nX-Ratelimit-Remaining: 950\nX-Ratelimit-Reset: 222\n\n{}", stderr: "" };
  assert.deepEqual((await readLimits(gh({ remaining: 900, reset: 111 }, plenty), "o/r")).resources.core, { remaining: 900, reset: 111 });
  await assert.rejects(readLimits(gh({ remaining: 900, reset: 111 }, { status: 1, stdout: "", stderr: "HTTP 502" }), "o/r"), /no x-ratelimit-remaining/);
});

test("non-rate-limit gh errors return immediately with zero retries and helpers classify accurately", async () => {
  let calls = 0;
  const result = await withReleaseApi({
    args: ["api", "repos/o/r/compare/main...abc"],
    run: async () => {
      calls += 1;
      return { status: 1, stdout: "", stderr: "HTTP 404: Not Found\n" };
    },
    readRateLimit: async () => {
      throw new Error("should not be called");
    },
  });
  assert.equal(result.status, 1);
  assert.equal(calls, 1);
  assert.equal(isRateLimitText("HTTP 403: API rate limit exceeded"), true);
  assert.equal(isRateLimitText("HTTP 404: Not Found"), false);
  assert.equal(isAmbiguousReleaseNotFound(["release", "view", "v1"], "release not found"), true);
  assert.equal(isAmbiguousReleaseNotFound(["api", "repos/o/r"], "release not found"), false);
  assert.deepEqual(rateLimitExhausted({ resources: { core: { remaining: 10 }, graphql: { remaining: 0, reset: 123 } } }), { resource: "graphql", reset: 123 });
  assert.equal(waitSecondsFor(null, 1_700_000_000_000), 60);
});

test("the scripts/release-gh/gh PATH shim finds the real gh without looping and retries after a rate-limit reset (#5189)", () => {
  const scratch = scratchDir("ouro-release-gh-");
  const bin = join(scratch, "bin");
  const state = join(scratch, "count");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
if [ "$1" = api ] && [ "$2" = rate_limit ]; then
  now=$(node -e 'console.log(Math.floor(Date.now() / 1000))')
  printf '{"resources":{"core":{"remaining":0,"reset":%s},"graphql":{"remaining":5000,"reset":%s}}}' "$now" "$now"
  exit 0
fi
n=$(cat "${state}" 2>/dev/null || echo 0)
n=$((n + 1))
printf '%s' "$n" > "${state}"
if [ "$n" -eq 1 ]; then
  echo "release not found" >&2
  exit 1
fi
echo '{"tagName":"v1.3.842"}'
`,
    { mode: 0o755 },
  );
  try {
    const shims = join(root, "scripts/release-gh");
    const run = spawnSync("gh", ["release", "view", "v1.3.842", "--json", "tagName"], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ OURO_RELEASE_API_MAX_WAIT_SECONDS: "10" }, [shims, bin]),
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), '{"tagName":"v1.3.842"}');
    assert.match(run.stderr, /::warning title=Release API rate limit::/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
