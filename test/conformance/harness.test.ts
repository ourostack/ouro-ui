import { expect, it } from "vitest";
import { brokenFor } from "./harness.ts";

it("runs each proof that a check can fail on exactly one shard, and all of them in an unsharded run", () => {
  const expectations = { LeftFull: "a", CachedFormatter: "b", SpacingSizedIcon: "c", ShadowFocusRing: "d", FillOnlyEdge: "e" };
  const names = (shard: { index: number; count: number } | null) => brokenFor(expectations, shard).map((entry) => entry.id.replace("Broken/", ""));
  expect(names(null)).toEqual(Object.keys(expectations));
  const shards = [1, 2, 3, 4].map((index) => names({ index, count: 4 }));
  expect(shards.flat().sort()).toEqual(Object.keys(expectations).sort());
  expect(Math.max(...shards.map((shard) => shard.length))).toBe(2);
});
