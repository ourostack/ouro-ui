import { setTimeout as delay } from "node:timers/promises";

export const FAMILY_CANONICAL = "https://raw.githubusercontent.com/ourostack/.github/main/brand/family.json";
/** The same file on the same branch from GitHub's API, for when the raw host is down (#7156). */
export const FAMILY_SECOND_ROUTE = "https://api.github.com/repos/ourostack/.github/contents/brand/family.json?ref=main";

export function familySourceUnavailable(status) {
  return status === 429 || status >= 500;
}

/**
 * Reads the canonical file: once, or up to three times when `strict`. When the raw host answers the first two with a
 * server error, the third goes to GitHub's API. A throttled read stays on the raw host.
 */
export async function fetchFamily({ strict, fetch = globalThis.fetch, sleep = delay, token = process.env.GH_TOKEN }) {
  let serverErrors = 0;
  for (let attempt = 0; ; attempt++) {
    const signal = globalThis.AbortSignal.timeout(15_000);
    const response = await (serverErrors === 2
      ? fetch(FAMILY_SECOND_ROUTE, { headers: { accept: "application/vnd.github.raw+json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal })
      : fetch(FAMILY_CANONICAL, { signal }));
    if (!strict || !familySourceUnavailable(response.status) || attempt === 2) return response;

    // Don't retry before GitHub asks, or hold the strict check for an unbounded wait.
    const after = response.headers.get("retry-after");
    const requested = after && !/^\d+$/.test(after) ? Date.parse(after) - Date.now() : Number(after) * 1000;
    if (requested > 60_000) return response;
    await response.body?.cancel();
    if (response.status >= 500) serverErrors++;
    const wait = Math.max(requested || 0, 5000 * 2 ** attempt);
    console.log(`Canonical family links: HTTP ${response.status}; retrying in ${wait} ms.`);
    await sleep(wait);
  }
}

const relevantFiles = new Set([
  ".github/workflows/sync-brand.yml",
  ".github/workflows/sync-brand-on-drift.yml",
  "site/scripts/brand.test.mjs",
  "site/scripts/family-drift.mjs",
  "site/scripts/family-drift.test.mjs",
  "site/scripts/sync-family.mjs",
  "site/src/family.json",
]);

export function familyDriftAction({ event, changedFiles, strict = false }) {
  if (strict || event !== "pull_request") return "fail";
  if (!changedFiles) return "fail";
  return changedFiles.some((file) => relevantFiles.has(file)) ? "fail" : "warn";
}
