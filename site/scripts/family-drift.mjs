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
