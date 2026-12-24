import { setTimeout as delay } from "node:timers/promises";

export const FAMILY_CANONICAL = "https://raw.githubusercontent.com/ourostack/.github/main/brand/family.json";

export function familySourceUnavailable(status) {
  return status === 429 || status >= 500;
}

export async function fetchFamily({ strict, fetch = globalThis.fetch, sleep = delay }) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(FAMILY_CANONICAL, { signal: globalThis.AbortSignal.timeout(15_000) });
    if (!strict || !familySourceUnavailable(response.status) || attempt === 2) return response;

    // Don't retry before GitHub asks, or hold the strict check for an unbounded wait.
    const after = response.headers.get("retry-after");
    const requested = after && !/^\d+$/.test(after) ? Date.parse(after) - Date.now() : Number(after) * 1000;
    if (requested > 60_000) return response;
    await response.body?.cancel();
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
