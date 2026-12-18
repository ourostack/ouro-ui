import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { LATENCY_SHARDS, latencySpecs, shardArgs, shardPaths } from "./latency-shards.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every latency spec file runs in exactly one unsplit shard or is partitioned by complementary grep/grepInvert, and no shard names a file that is gone", () => {
  const all = LATENCY_SHARDS.flatMap((shard) => shard.files);
  assert.deepEqual([...new Set(all)].sort(), latencySpecs());
  for (const file of latencySpecs()) {
    const shards = LATENCY_SHARDS.filter((shard) => shard.files.includes(file));
    if (shards.length === 1) {
      assert.equal(shards[0].grep, undefined, `${file} appears once and must not drop tests with grep`);
    } else {
      assert.equal(shards.length, 2, file);
      assert.equal(shards.filter((shard) => shard.grep).length, 1, file);
      assert.equal(shards.filter((shard) => shard.grepInvert).length, 1, file);
      assert.equal(shards[0].grep ?? shards[0].grepInvert, shards[1].grep ?? shards[1].grepInvert, file);
    }
  }
});

test("split grep filters have no whitespace or shell glob characters and never match unsplit files riding on a grepInvert shard", () => {
  for (const shard of LATENCY_SHARDS) {
    const pattern = shard.grep ?? shard.grepInvert;
    if (!pattern) continue;
    assert.doesNotMatch(pattern, /[\s*?[\]]/, "unquoted $(node scripts/latency-shards.mjs N) must not split or glob");
  }
  const source3 = readFileSync(join(root, "site/e2e/chapter-three.latency.spec.ts"), "utf8");
  const copy3 = readFileSync(join(root, "site/src/voyage/chapters/chapter-three-copy.ts"), "utf8");
  const controls3 = copy3.match(/CHAPTER_THREE_CONTROLS = \[([^\]]+)\]/)[1].split(",").map((name) => name.trim().replaceAll('"', ""));
  const orders3 = [...source3.matchAll(/^ {2}"([^"]+)": \{$/gm)].map((match) => match[1]).filter((name) => /,/.test(name));
  const titles3 = [...controls3, ...orders3].map((id) => `${id} answers within 100 ms`);
  const splitPattern = new RegExp(LATENCY_SHARDS[0].grep);
  const matched3 = titles3.filter((title) => splitPattern.test(title));
  assert.deepEqual(matched3.map((title) => title.split(" ")[0]), ["encounter-code", "palette", "feathers", "surface", "saloon-code", "organ", "reveal", "again"]);
  assert.ok(orders3.length > 0 && matched3.every((title) => !orders3.some((order) => title.startsWith(order))));
  // Non-chapter specs riding on grepInvert shards must never match SPLIT_FIRST so every test in them runs.
  for (const sample of [
    "the menu on / opens within 100 ms",
    "the menu on /docs/button/ opens within 100 ms",
    "the switch to still water draws no long frame",
    "dashboard-page paints first within its ceiling on a phone, at 4× slower CPU",
    "a pointer tab switch draws the panel whole in the frame it first appears",
    "a key tab switch draws the panel whole in the frame it first appears",
  ]) {
    assert.equal(splitPattern.test(sample), false, sample);
  }
});

test("every latency shard stays within 210 seconds of measured work", () => {
  for (const shard of LATENCY_SHARDS) assert.ok(shard.seconds <= 210, `${shard.files.join(", ")}: ${shard.seconds}s`);
});

test("shardPaths gives the shard's files as paths, shardArgs adds its title filter, and both refuse a shard that does not exist", () => {
  assert.deepEqual(shardPaths(4), ["site/e2e/stage.latency.spec.ts"]);
  assert.deepEqual(shardArgs(4), shardPaths(4));
  assert.equal(shardArgs(1).at(-1), `--grep=${LATENCY_SHARDS[0].grep}`);
  assert.equal(shardArgs(5).at(-1), `--grep-invert=${LATENCY_SHARDS[4].grepInvert}`);
  assert.throws(() => shardArgs(0), /does not exist/);
  assert.throws(() => shardPaths(0), /does not exist/);
  assert.throws(() => shardPaths(LATENCY_SHARDS.length + 1), /does not exist/);
});

test("ci.yml runs one latency shard per entry, each over its own spec files", () => {
  const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const shards = workflow.match(/^ {4}name: latency \(\$\{\{ matrix\.shard \}\}\/(\d+)\)\n[\s\S]*?^ {8}shard: \[([\d, ]+)\]$/m);
  assert.deepEqual(shards[2].split(",").map(Number), LATENCY_SHARDS.map((_, index) => index + 1));
  assert.equal(Number(shards[1]), LATENCY_SHARDS.length);
});
