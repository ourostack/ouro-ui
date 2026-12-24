// Release's gh wrapper (#5189): distinguishes a GitHub API rate-limit 403 from "release not found"
// (which `gh release view` and `gh release upload` print on a 403) and waits for the rate-limit
// reset rather than failing a release job or letting cleanup delete a published tag. Any genuine
// non-rate-limit error (real 404, 422, 500) returns at once with no blind retry.
//
//   node scripts/release-api.mjs <gh args>...   what scripts/release-gh/gh runs, first on the PATH
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** At most how many reset waits one gh call makes before failing. */
export const MAX_WAITS = 2;
/** Default ceiling on a single wait for reset (25 minutes); fits inside release.yml's 30–60 min jobs. */
export const DEFAULT_MAX_WAIT_SECONDS = 1500;
/** Padding past GitHub's reset timestamp so the quota has actually refreshed when the retry runs. */
export const RESET_BUFFER_SECONDS = 2;

const RATE_LIMIT_RE = /API rate limit exceeded|secondary rate limit|HTTP (?:403|429)[^\n]*rate limit/i;
const RELEASE_NOT_FOUND_RE = /release not found/i;

/** Whether gh's output explicitly names a GitHub API rate limit. */
export function isRateLimitText(text) {
  return RATE_LIMIT_RE.test(text);
}

/**
 * Whether gh's failure is an ambiguous `release not found`: `gh release view` and `gh release upload`
 * report an installation rate-limit 403 with that exact message (#5189), so `/rate_limit` (which costs
 * no quota) must confirm the token still has calls left before callers treat it as a missing release.
 */
export function isAmbiguousReleaseNotFound(args, text) {
  return args[0] === "release" && RELEASE_NOT_FOUND_RE.test(text);
}

/**
 * Picks the exhausted resource (`core` or `graphql`) from a `/rate_limit` JSON body, or null when
 * both have remaining calls. Returns `{ resource, reset }` when exhausted.
 */
export function rateLimitExhausted(limits) {
  const resources = limits?.resources;
  if (!resources || typeof resources !== "object") return null;
  for (const resource of ["core", "graphql"]) {
    const bucket = resources[resource];
    if (bucket && typeof bucket.remaining === "number" && bucket.remaining <= 0) {
      return { resource, reset: typeof bucket.reset === "number" ? bucket.reset : null };
    }
  }
  return null;
}

/**
 * What `/rate_limit` shows, read with `gh(args)`, with GitHub's other core count in place of `core` when
 * that one is lower. GitHub keeps two for one token, with different reset times, and which one it enforces
 * is not known (scripts/api-reserve.mjs); an Actions runs request's headers have shown the other. Throws
 * when a count it needs cannot be read, so a call is never cleared on one count alone.
 */
export async function readLimits(gh, repo = process.env.GITHUB_REPOSITORY) {
  const shown = await gh(["api", "rate_limit"]);
  if (shown.status !== 0) throw new Error(String(shown.stderr) || `exit ${shown.status}`);
  const limits = JSON.parse(String(shown.stdout));
  if (rateLimitExhausted(limits)) return limits;
  // `--include` prints a refusal's headers too, so the exit status does not matter.
  const head = String((await gh(["api", "--include", `repos/${repo}/actions/runs?per_page=1`])).stdout);
  const [remaining, reset] = ["remaining", "reset"].map((name) => Number.parseInt(head.match(new RegExp(`^x-ratelimit-${name}: *(\\d+)`, "im"))?.[1], 10));
  if (Number.isNaN(remaining)) throw new Error("no x-ratelimit-remaining header");
  if (remaining < limits.resources.core.remaining) limits.resources.core = { remaining, reset };
  return limits;
}

/** Seconds to sleep until `resetEpoch` (+ buffer); defaults to 60 s if GitHub gave no reset epoch. */
export function waitSecondsFor(resetEpoch, nowMs = Date.now()) {
  if (typeof resetEpoch !== "number" || !Number.isFinite(resetEpoch)) return 60;
  return Math.max(1, Math.ceil(resetEpoch - nowMs / 1000) + RESET_BUFFER_SECONDS);
}

/**
 * The real `name`: the first on PATH after this script's own shim folder, however PATH spells it.
 */
export function realBinary(name, shims, pathValue = process.env.PATH ?? "") {
  const own = realpathSync(shims);
  const folders = pathValue.split(delimiter).filter(Boolean);
  const at = folders.findIndex((folder) => existsSync(folder) && realpathSync(folder) === own);
  for (const folder of folders.slice(at + 1)) {
    const candidate = join(folder, name);
    if (existsSync(candidate) && dirname(realpathSync(candidate)) !== own) return candidate;
  }
  throw new Error(`no ${name} on the PATH after ${shims}`);
}

/**
 * Runs `run(args)` (`{ status, stdout, stderr }` as Buffers or strings). On a rate-limit 403 — or on
 * `gh release` reporting "release not found" while `/rate_limit` shows zero remaining calls — waits
 * until the reset timestamp and tries again, up to `maxWaits`. Never lets an unverified or
 * rate-limited "release not found" pass through with that text, so cleanup cannot delete a live tag.
 */
export async function withReleaseApi({
  args,
  run,
  readRateLimit,
  sleep = (seconds) => delay(seconds * 1000),
  now = () => Date.now(),
  log = console.error,
  maxWaits = MAX_WAITS,
  maxWaitSeconds = DEFAULT_MAX_WAIT_SECONDS,
}) {
  const toBuffer = (value) => (Buffer.isBuffer(value) ? value : Buffer.from(String(value ?? ""), "utf8"));
  const subcommand = args.slice(0, 2).join(" ") || "gh";

  for (let waited = 0; ; waited += 1) {
    const result = await run(args);
    const stdout = toBuffer(result.stdout);
    const stderr = toBuffer(result.stderr);
    if (result.status === 0) return { status: 0, stdout, stderr };

    const combined = `${stdout.toString("utf8")}\n${stderr.toString("utf8")}`;
    const explicit = isRateLimitText(combined);
    const ambiguous = !explicit && isAmbiguousReleaseNotFound(args, combined);
    if (!explicit && !ambiguous) return { status: result.status, stdout, stderr };

    let limits;
    try {
      limits = await readRateLimit();
    } catch {
      limits = null;
    }

    const exhausted = rateLimitExhausted(limits);
    if (ambiguous && limits !== null && !exhausted) {
      // Confirmed: quota remains, so this really is a missing release (404). No blind retry.
      return { status: result.status, stdout, stderr };
    }
    if (ambiguous && limits === null) {
      // Could not read /rate_limit to prove a genuine 404: never echo "release not found" back to callers.
      const message = `HTTP 403/unknown: could not read /rate_limit to confirm missing release for \`gh ${subcommand}\` (#5189).\n`;
      return { status: result.status || 1, stdout: Buffer.alloc(0), stderr: Buffer.from(message, "utf8") };
    }

    const waitSeconds = waitSecondsFor(exhausted?.reset, now());
    if (waited >= maxWaits || waitSeconds > maxWaitSeconds) {
      const why = waited >= maxWaits ? `still rate-limited after ${maxWaits} waits` : `reset wait ${waitSeconds}s exceeds ${maxWaitSeconds}s cap`;
      const message = `HTTP 403: GitHub API rate limit exhausted for \`gh ${subcommand}\` (${why}; #5189).\n`;
      log(`::error title=Release API rate limit::${message.trim()}`);
      return { status: result.status || 1, stdout: Buffer.alloc(0), stderr: Buffer.from(message, "utf8") };
    }

    const resetIso = typeof exhausted?.reset === "number" ? new Date(exhausted.reset * 1000).toISOString() : "unknown";
    log(`::warning title=Release API rate limit::GitHub ${exhausted?.resource ?? "core"} rate limit exhausted for \`gh ${subcommand}\` (reset at ${resetIso}); waiting ${waitSeconds}s before retrying (#5189).`);
    await sleep(waitSeconds);
  }
}

/** Runs the real `gh` binary, buffering stdout and stderr so a failed rate-limited attempt never leaks output. */
function runBinary(binary, args) {
  return new Promise((done) => {
    const child = spawn(binary, args, { stdio: ["inherit", "pipe", "pipe"] });
    const out = [];
    const err = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => err.push(chunk));
    child.on("close", (code, signal) => done({
      status: code ?? (signal ? 1 : 0),
      stdout: Buffer.concat(out),
      stderr: Buffer.concat(err),
    }));
  });
}

/* istanbul ignore next @preserve -- CLI entrypoint */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const shims = join(dirname(fileURLToPath(import.meta.url)), "release-gh");
  const binary = realBinary("gh", shims);
  const envCap = Number(process.env.OURO_RELEASE_API_MAX_WAIT_SECONDS);
  const maxWaitSeconds = Number.isFinite(envCap) && envCap > 0 ? envCap : DEFAULT_MAX_WAIT_SECONDS;
  const result = await withReleaseApi({
    args,
    run: (argv) => runBinary(binary, argv),
    readRateLimit: () => readLimits((argv) => runBinary(binary, argv)),
    maxWaitSeconds,
  });
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  process.exit(result.status);
}
