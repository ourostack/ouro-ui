import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyStateShares, type StateProof } from "../registry/ouro/check/state-proof.ts";
import { storyStateVisits, type StoryStatePlan, type StoryStateRecord, type StoryStateSuite, type StoryStateVisit } from "../test/story-state-evidence.ts";

const visitKey = (story: string, visit: StoryStateVisit) => JSON.stringify([story, visit.width, visit.height, visit.scheme]);

/** Fail if any story, viewport, scheme or state partition is absent or disagrees with its shares. */
export function verifyStoryStateReports(reports: StoryStateRecord[][], suite: StoryStateSuite, count: number): void {
  if (!Number.isSafeInteger(count) || count < 1 || reports.length !== count) {
    throw new Error(`Ouro check: missing story state shard: received ${reports.length} of ${count}`);
  }
  const seenShards = new Set<number>();
  const groups = new Map<string, StateProof[]>();
  let reference: StoryStatePlan | undefined;
  for (const [reportIndex, records] of reports.entries()) {
    if (!Array.isArray(records)) throw new Error("Ouro check: invalid story state evidence");
    const plans = records.filter((record) => record?.kind === "plan");
    const plan = plans[0];
    if (plans.length !== 1 || !plan || plan.suite !== suite || plan.shard?.count !== count ||
      !Number.isSafeInteger(plan.shard.index) || plan.shard.index !== reportIndex + 1 ||
      !(plan.selection === null || typeof plan.selection === "string") || !Array.isArray(plan.stories) ||
      plan.stories.some((story) => typeof story?.id !== "string" || !story.id ||
        !Number.isSafeInteger(story.count) || story.count < 1)) {
      throw new Error("Ouro check: invalid story state plan");
    }
    if (seenShards.has(plan.shard.index)) throw new Error(`Ouro check: repeated story state shard ${plan.shard.index}/${count}`);
    seenShards.add(plan.shard.index);
    if (new Set(plan.stories.map((story) => story.id)).size !== plan.stories.length || (plan.selection === null && plan.stories.length === 0)) {
      throw new Error("Ouro check: invalid or empty full story state plan");
    }
    if (reference && JSON.stringify([plan.selection, plan.stories]) !== JSON.stringify([reference.selection, reference.stories])) {
      throw new Error("Ouro check: state shards saw different story plans");
    }
    reference ??= plan;
    const stories = new Map(plan.stories.map(({ id, count: partitions }) => [id, partitions]));
    const visits = new Set(storyStateVisits[suite].map((visit) => visitKey("", visit)));
    for (const record of records) {
      if (record === plan) continue;
      if (!record || record.kind !== "proof" || record.suite !== suite || !stories.has(record.story) ||
        !record.visit || !visits.has(visitKey("", record.visit)) ||
        !record.proof || record.proof.partition?.count !== stories.get(record.story)) {
        throw new Error("Ouro check: invalid or unexpected story state evidence");
      }
      const key = visitKey(record.story, record.visit);
      const shares = groups.get(key) ?? [];
      shares.push(record.proof);
      groups.set(key, shares);
    }
  }
  if (seenShards.size !== count || !reference) throw new Error("Ouro check: missing story state shard");
  for (const { id } of reference.stories) {
    for (const visit of storyStateVisits[suite]) verifyStateShares(groups.get(visitKey(id, visit)) ?? []);
  }
}

export async function verifyStoryStateArtifacts(dir: string, prefix: string, suite: StoryStateSuite, count: number): Promise<void> {
  if (!/^[\w-]+-$/.test(prefix) || !(suite in storyStateVisits) || !Number.isSafeInteger(count) || count < 1) {
    throw new Error("Ouro check: invalid story state artifact arguments");
  }
  const reports = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const file = join(dir, `${prefix}${index + 1}`, "records.jsonl");
    return (await readFile(file, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as StoryStateRecord);
  }));
  verifyStoryStateReports(reports, suite, count);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [dir, prefix, suite, count] = process.argv.slice(2);
  if (!dir || !prefix || (suite !== "ouro" && suite !== "nova") || !count) {
    throw new Error("Usage: node scripts/check-story-state.mts <artifact directory> <prefix> <ouro|nova> <shard count>");
  }
  await verifyStoryStateArtifacts(dir, prefix, suite, Number(count));
  console.log(`Ouro check: verified all ${count} ${suite} story state shards`);
}
