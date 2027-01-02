// The pages' size checks, on the built site alone, so a pull request hears in minutes that a page is over its ceiling or
// that its ceiling raise is a few bytes off. site/e2e/catalog.spec.ts judges the same sizes in an e2e shard, which waits for
// a runner with every other shard: two pull requests each waited over an hour and a half to be told one number, and the push
// that set it ran everything again (#8009). ci.yml's site-build job runs this on a pull request beside the yield job, before
// the shards start, and a failed job cancels the run (scripts/ci-fail-fast.mjs).
//
// It decides nothing new: the sizes, the ceilings and the verdict are catalog.spec.ts's own, which still runs and still
// decides. It compares only with the exact sizes of the commit the pull request merges into, and builds nothing to get them.
// Without them it says the sizes and fails nothing: main may be over already, which is no fault of this pull request.
//
//   node scripts/size-early.mjs [site/dist]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { distGzip, distHashes, initialFiles } from "../site/e2e/bytes.ts";
import { evaluateExpr } from "./ceiling-fold.mjs";
import { measure, pages, readCeilings, readMargin } from "./size-budget.mjs";
import { judgeSizes, readBase, readRaises, writeBaseReports } from "./size-gate.mjs";

/** The pages whose first JavaScript has a ceiling, with the page module each loads. */
const scripts = { home: "voyage", nautilus: "voyage", docs: "docs" };

/** The JavaScript ceilings in catalog.spec.ts (MEASURED plus MARGIN), and that margin, in bytes. */
export function readScriptCeilings(spec) {
  const measured = spec.match(/^const MEASURED = \{([^}]*)\}/m)?.[1];
  const margin = Number(spec.match(/^const MARGIN = (\d+);/m)?.[1]);
  if (!measured || !margin) throw new Error("catalog.spec.ts has no MEASURED or no MARGIN.");
  const ceilings = Object.fromEntries([...measured.matchAll(/(\w+):\s*([^,]+)/g)].map(([, kind, bytes]) => [kind, evaluateExpr(bytes) + margin]));
  return { ceilings, margin };
}

/** Each page size of a build, grouped by the check catalog.spec.ts reports it under and with the same names. */
export function measureSite(dist, spec) {
  const { ceilings, margin } = readScriptCeilings(spec);
  const manifest = JSON.parse(readFileSync(resolve(dist, ".vite/manifest.json"), "utf8"));
  const hashes = distHashes(dist);
  const checks = { closure: {}, "page-css": {}, "shell-css": {} };
  for (const [name, kind] of Object.entries(scripts)) {
    const bytes = initialFiles(manifest, kind).reduce((sum, file) => sum + distGzip(file, hashes, dist), 0);
    checks.closure[`${name} initial JavaScript, gzip bytes`] = { bytes, ceiling: ceilings[kind], budget: margin };
  }
  const budget = readMargin(spec);
  const css = measure(dist, readCeilings(spec));
  for (const { name, check } of pages) {
    const { bytes, ceiling } = css.find((result) => result.name === name);
    checks[check][`${name} CSS, gzip bytes`] = { bytes, ceiling, budget };
  }
  // catalog.spec.ts measures the docs index in both of its tests, and each report has it.
  checks["shell-css"]["docs CSS, gzip bytes"] = checks["page-css"]["docs CSS, gzip bytes"];
  return checks;
}

/** Judges each check as a pull request's own run does. Without the exact sizes of its base it says the sizes and fails nothing: e2e finds out whose bytes they are. */
export function judgeEarly(checks, { baseFor = () => null, raises = readRaises() } = {}) {
  const verdicts = Object.entries(checks).map(([check, sizes]) => {
    const base = baseFor(check);
    const exact = base && !(base.origin?.behind > 0) && !base.origin?.unread;
    return judgeSizes(sizes, { mode: exact ? "pull" : "main", base: exact ? base : null, raises, own: true });
  });
  return { lines: verdicts.flatMap((verdict) => verdict.lines), failures: verdicts.flatMap((verdict) => verdict.failures) };
}

/** Whether the pull request changes a raise file: `git diff` against the commit it merges into. Any doubt says yes. */
function changesRaises() {
  try {
    execFileSync("git", ["diff", "--quiet", "HEAD^1", "HEAD", "--", "ceiling-raises/"], { stdio: "ignore" });
    return false;
  } catch {
    return true;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const checks = measureSite(process.argv[2] ?? "site/dist", readFileSync("site/e2e/catalog.spec.ts", "utf8"));
  let verdict = judgeEarly(checks);
  // The base's reports cost several of the API requests every run shares, so they are read only when they can matter: to judge
  // a raise, or a page past the room from before "up to", which something measured since then has to cover. Nothing is built here.
  const raises = readRaises();
  const past = Object.values(checks).some((sizes) => Object.entries(sizes).some(([name, size]) => size.bytes > size.ceiling + (raises[name]?.fixed ?? 0)));
  if (past || changesRaises()) {
    await writeBaseReports(Object.keys(checks), { repo: process.env.GITHUB_REPOSITORY, api: process.env.GITHUB_API_URL ?? "https://api.github.com", token: process.env.GH_TOKEN, sha: process.env.GITHUB_SHA }, { build: null });
    verdict = judgeEarly(checks, { baseFor: readBase });
  }
  for (const line of verdict.lines) console.log(`size-early ${line}`);
  for (const failure of verdict.failures) console.log(`::error title=Page size::${failure}`);
  if (verdict.failures.length > 0) process.exit(1);
}
