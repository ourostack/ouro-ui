// Release API reserve (#5189): non-release polling and reporting workflows share the repository's
// 1,000 req/hr GITHUB_TOKEN budget with Release. Checking `/rate_limit` (which costs 0 quota) lets
// lower-priority workflows yield once core remaining calls drop below RELEASE_RESERVE, so Release
// is never starved.
//
//   node scripts/api-reserve.mjs [--reserve <n>] [--label <workflow>]
//       reads GH_TOKEN (or GITHUB_TOKEN), writes ok=true|false, remaining=<n> and limit=<n> to
//       $GITHUB_OUTPUT, and appends one budget line to $GITHUB_STEP_SUMMARY when set.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Calls kept in reserve for Release and main-push work out of GITHUB_TOKEN's 1,000 req/hr pool. */
export const RELEASE_RESERVE = 250;

/**
 * Reads `x-ratelimit-remaining` from a Response's headers, or null when absent or non-numeric.
 */
export function parseRemaining(headers) {
  const raw = typeof headers?.get === "function" ? headers.get("x-ratelimit-remaining") : headers?.["x-ratelimit-remaining"];
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Checks GitHub's `/rate_limit` endpoint (which does not consume core quota) against `reserve`.
 * Returns `{ ok, remaining, limit, reset, unreadable }`. Fails open (`ok: true, unreadable: true`)
 * when GitHub cannot be read so a transient blip does not silently disable reporting.
 */
export async function checkReserve({ fetch = globalThis.fetch, token, reserve = RELEASE_RESERVE } = {}) {
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  try {
    const response = await fetch("https://api.github.com/rate_limit", { headers });
    if (!response.ok) return { ok: true, remaining: null, limit: null, reset: null, unreadable: true };
    const body = await response.json();
    const core = body?.resources?.core;
    if (!core || typeof core.remaining !== "number") return { ok: true, remaining: null, limit: null, reset: null, unreadable: true };
    const limit = typeof core.limit === "number" ? core.limit : null;
    const reset = typeof core.reset === "number" ? core.reset : null;
    return { ok: core.remaining >= reserve, remaining: core.remaining, limit, reset, unreadable: false };
  } catch {
    return { ok: true, remaining: null, limit: null, reset: null, unreadable: true };
  }
}

/* istanbul ignore next @preserve -- CLI entrypoint */
async function main(argv) {
  let reserve = RELEASE_RESERVE;
  let label = "This workflow";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--reserve" && argv[i + 1]) reserve = Number(argv[++i]);
    else if (argv[i] === "--label" && argv[i + 1]) label = argv[++i];
  }
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  const status = await checkReserve({ token, reserve });
  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    appendFileSync(output, `ok=${status.ok}\n`);
    if (status.remaining !== null) appendFileSync(output, `remaining=${status.remaining}\n`);
    if (status.limit !== null) appendFileSync(output, `limit=${status.limit}\n`);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (status.unreadable) {
    console.log(`${label}: could not read /rate_limit; proceeding (fail-open).`);
    return 0;
  }
  const resetIso = status.reset ? new Date(status.reset * 1000).toISOString() : "unknown";
  const budgetLine = `API budget: ${status.remaining}/${status.limit ?? "?"} core calls left (Release reserve: ${reserve}, resets ${resetIso}).`;
  if (!status.ok) {
    console.log(`::notice title=Yielding to Release API reserve::${label} skipped to protect the Release reserve (${budgetLine})`);
    if (summary) appendFileSync(summary, `- Yielded to the Release API reserve (${budgetLine})\n`);
    return 0;
  }
  console.log(`${label}: ${budgetLine}`);
  if (summary) appendFileSync(summary, `- ${budgetLine}\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
