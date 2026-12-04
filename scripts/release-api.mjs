import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const releaseToken = () => process.env.RELEASE_API_TOKEN || process.env.GH_TOKEN;

const outputOf = (error) =>
  [error?.stdout, error?.stderr]
    .filter(Boolean)
    .map((value) => value.toString().trim())
    .filter(Boolean)
    .join("\n") || error?.message || String(error);

/** Rate-limited 403/429 responses are retryable; missing releases and other forbidden responses are not. */
export function isRateLimitError(error) {
  const message = outputOf(error);
  if (/\bHTTP\s*429\b/i.test(message)) return true;
  return /\bHTTP\s*403\b/i.test(message) && /(api|secondary) rate limit|rate limit exceeded|abuse detection/i.test(message);
}

function runGh(args, token = releaseToken()) {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      env: { ...process.env, ...(token ? { GH_TOKEN: token } : {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    throw new Error(outputOf(error), { cause: error });
  }
}

function coreReset(token) {
  const value = runGh(["api", "rate_limit", "--jq", ".resources.core.reset"], token).trim();
  if (!/^\d+$/.test(value)) throw new Error(`GitHub returned an invalid core rate-limit reset time: ${value}`);
  return Number(value);
}

/**
 * Runs a `gh release` command, waiting for the core reset only when GitHub explicitly rate-limits
 * it. `run`, `reset`, `wait`, `now` and `log` are injectable so reset handling is deterministic in tests.
 */
export async function runReleaseApi(args, {
  run = runGh,
  reset = coreReset,
  wait = (ms) => sleep(ms),
  now = Date.now,
  log = console.error,
  onRequest = () => {},
} = {}) {
  const token = releaseToken();
  for (;;) {
    try {
      onRequest();
      return await run(args, token);
    } catch (error) {
      if (!isRateLimitError(error)) throw error;
      onRequest();
      const resetAt = await reset(token);
      const delayMs = Math.max(1000, resetAt * 1000 - now() + 1000);
      log(`::notice::GitHub rate-limited a Release API call; waiting ${Math.ceil(delayMs / 1000)}s for the core reset.`);
      await wait(delayMs);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] !== "release" || args.length < 2) {
    console.error("::error::usage: node scripts/release-api.mjs release <gh release arguments>");
    return 2;
  }
  let requests = 0;
  try {
    process.stdout.write(await runReleaseApi(args, { onRequest: () => { requests += 1; } }));
    return 0;
  } catch (error) {
    console.error(`::error::${outputOf(error)}`);
    return 1;
  } finally {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Release API wrapper command invocations: ${requests} (includes rate-limit resets).\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
