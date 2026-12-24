// Release API reserve (#5189): non-release polling and reporting workflows share the repository's
// 1,000 req/hr GITHUB_TOKEN budget with Release. Lower-priority workflows yield once the core calls
// left drop below RELEASE_RESERVE, so Release is never starved.
//
//   node scripts/api-reserve.mjs [--reserve <n>] [--label <workflow>]
//       reads GH_TOKEN (or GITHUB_TOKEN) and GITHUB_REPOSITORY, writes ok=true|false, remaining=<n> and limit=<n> to
//       $GITHUB_OUTPUT, and appends one budget line to $GITHUB_STEP_SUMMARY when set.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Calls kept in reserve for Release and main-push work out of GITHUB_TOKEN's 1,000 req/hr pool. */
export const RELEASE_RESERVE = 250;

/**
 * Compares `reserve` with the core calls left. GitHub keeps two `core` counts for one token, with
 * different reset times: `/rate_limit` shows one and an Actions runs request's headers have shown the
 * other. Which one GitHub enforces is not known, so the lower decides. Reading them costs one call.
 * Returns `{ ok, remaining, limit, reset, unreadable }`. One readable count is enough; with neither it
 * fails open (`ok: true, unreadable: true`), so a transient blip does not silently disable reporting.
 */
export async function checkReserve({ fetch = globalThis.fetch, token, repo = process.env.GITHUB_REPOSITORY, reserve = RELEASE_RESERVE } = {}) {
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const read = async (path, count) => count(await fetch(`https://api.github.com/${path}`, { headers }));
  const answers = await Promise.allSettled([
    read("rate_limit", async (response) => (await response.json()).resources.core),
    // A refusal's headers carry the count too, so the status does not matter.
    read(`repos/${repo}/actions/runs?per_page=1`, (response) => {
      const header = (name) => Number.parseInt(response.headers.get(`x-ratelimit-${name}`), 10);
      return { remaining: header("remaining"), limit: header("limit"), reset: header("reset") };
    }),
  ]);
  const counts = answers.map((answer) => answer.value).filter((count) => Number.isFinite(count?.remaining));
  if (counts.length === 0) return { ok: true, remaining: null, limit: null, reset: null, unreadable: true };
  const { remaining, limit, reset } = counts.reduce((low, count) => (count.remaining < low.remaining ? count : low));
  return { ok: remaining >= reserve, remaining, limit, reset, unreadable: false };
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
    console.log(`${label}: could not read the calls left; proceeding (fail-open).`);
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
