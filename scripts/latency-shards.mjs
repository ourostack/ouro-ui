// Which latency spec files each CI shard runs. The latency suite runs one test at a time on its own
// runner so no other test shares the CPU; each shard is a runner of its own, so the suite's wall
// clock is its longest shard's. Shards are balanced by the spec files' measured seconds; each shard
// also repeats about 70 seconds of setup (the container, the install and the site build), which
// the balance leaves out.
//
//   node scripts/latency-shards.mjs <shard>   prints the shard's spec files and title filter, for `pnpm test:latency`
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Controls run in each chapter's first shard; every remaining test across those chapters runs under `--grep-invert` with this same pattern. */
const CHAPTER_ONE_FIRST = "shipyard-code|next|launch|signed-next|sign|leave|order|jobs";
const CHAPTER_TWO_FIRST = "chart-room-code|ports|classify|members|radio-code|catalogue-code|filter|museum|channels|sort|react|compose";
const CHAPTER_THREE_FIRST = "organ|again|reveal|feathers|encounter-code|surface|palette|saloon-code";
const SPLIT_FIRST = `\\b(${CHAPTER_THREE_FIRST}|${CHAPTER_ONE_FIRST}|${CHAPTER_TWO_FIRST})\\sanswers`;

/**
 * Each shard's spec files, with the seconds they took in merge_group run 49451552171 (jobs
 * 152226492340–152226492526). Chapter I (265 s), II (241 s) and III (298 s) each run their
 * heavier controls in their own shard (`grep: SPLIT_FIRST`) and pool their lighter remainders into
 * shards 5 and 6 (`grepInvert: SPLIT_FIRST`), keeping all six shards within 190–206 s of test work
 * (shard 6 sits at 166 s of tests to offset its extra pattern-app build). A shard with a `grep` or
 * `grepInvert` runs only the tests whose title matches (or does not match) it.
 */
export const LATENCY_SHARDS = [
  { files: ["chapter-three.latency.spec.ts"], grep: SPLIT_FIRST, seconds: 206 },
  { files: ["chapter-one.latency.spec.ts"], grep: SPLIT_FIRST, seconds: 204 },
  { files: ["chapter-two.latency.spec.ts"], grep: SPLIT_FIRST, seconds: 200 },
  { files: ["stage.latency.spec.ts"], seconds: 190 },
  { files: ["chapter-three.latency.spec.ts", "site-menu.latency.spec.ts", "stage-switch.latency.spec.ts"], grepInvert: SPLIT_FIRST, seconds: 195 },
  { files: ["chapter-one.latency.spec.ts", "chapter-two.latency.spec.ts", "patterns.latency.spec.ts", "tabs.latency.spec.ts"], grepInvert: SPLIT_FIRST, seconds: 166 },
];

/** The spec files on disk, as the latency config matches them. */
export function latencySpecs(dir = join(root, "site/e2e")) {
  return readdirSync(dir).filter((name) => name.endsWith(".latency.spec.ts")).sort();
}

/** The arguments `playwright test` takes to run only this shard (1-based): its spec paths, then its title filter if it has one. */
export function shardArgs(shard) {
  const entry = LATENCY_SHARDS[shard - 1];
  const filter = entry?.grep ? [`--grep=${entry.grep}`] : entry?.grepInvert ? [`--grep-invert=${entry.grepInvert}`] : [];
  return [...shardPaths(shard), ...filter];
}

/** The paths `playwright test` takes to run only this shard (1-based). */
export function shardPaths(shard) {
  const entry = LATENCY_SHARDS[shard - 1];
  if (!entry) throw new Error(`latency shard ${shard} does not exist: there are ${LATENCY_SHARDS.length}`);
  return entry.files.map((file) => `site/e2e/${file}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(shardArgs(Number(process.argv[2])).join(" "));
