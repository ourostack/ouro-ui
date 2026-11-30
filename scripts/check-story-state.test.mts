import assert from "node:assert/strict";
import { test } from "node:test";
import { storyStateVisits, type StoryStatePlan, type StoryStateRecord } from "../test/story-state-evidence.ts";
import { verifyStoryStateReports } from "./check-story-state.mts";

function reports() {
  const plans: StoryStatePlan[] = [1, 2].map((index) => ({
    kind: "plan",
    suite: "ouro",
    shard: { index, count: 2 },
    selection: null,
    stories: [{ id: "Fixture/Story", count: 2 }],
  }));
  return plans.map((plan) => [
    plan,
    ...storyStateVisits.ouro.map((visit): StoryStateRecord => ({
      kind: "proof",
      suite: "ouro",
      story: "Fixture/Story",
      visit,
      proof: { partition: { index: plan.shard.index - 1, count: 2 }, targets: ["button"], shared: [{ path: "hover:row", targets: ["button", "menu"] }] },
    })),
  ]);
}

test("story state evidence covers every planned story, visit and partition", () => {
  assert.doesNotThrow(() => verifyStoryStateReports(reports(), "ouro", 2));
  const missingVisit = reports().map(([plan, ...proofs]) => [plan!, ...proofs.filter((record) => record.kind !== "proof" || record.visit.width !== 390)]);
  assert.throws(() => verifyStoryStateReports(missingVisit, "ouro", 2), /missing state partition/);
  const missingPart = reports();
  missingPart[1]!.pop();
  assert.throws(() => verifyStoryStateReports(missingPart, "ouro", 2), /missing state partition/);
  assert.throws(() => verifyStoryStateReports(reports().slice(0, 1), "ouro", 2), /missing story state shard/);
});

test("story state evidence rejects different inventories, duplicate shares and inconsistent plans", () => {
  const changed = reports();
  const changedProof = changed[1]![1]!;
  if (changedProof.kind !== "proof") throw new Error("expected proof");
  const targets = changedProof.proof.shared[0]!.targets;
  if (!targets) throw new Error("expected shared targets");
  targets.push("other");
  assert.throws(() => verifyStoryStateReports(changed, "ouro", 2), /different targets in a shared reveal/);

  const duplicate = reports();
  duplicate[0]!.push(duplicate[0]![1]!);
  assert.throws(() => verifyStoryStateReports(duplicate, "ouro", 2), /repeated state partition/);

  const alteredPlan = reports();
  const plan = alteredPlan[1]![0]!;
  if (plan.kind !== "plan") throw new Error("expected plan");
  plan.stories.push({ id: "Fixture/Other", count: 1 });
  assert.throws(() => verifyStoryStateReports(alteredPlan, "ouro", 2), /different story plans/);
});

test("story state evidence rejects unexpected visits, incorrect partitions and an empty full sweep", () => {
  const unexpected = reports();
  const proof = unexpected[0]![1]!;
  if (proof.kind !== "proof") throw new Error("expected proof");
  proof.visit = { width: 800, height: 600, scheme: "light" };
  assert.throws(() => verifyStoryStateReports(unexpected, "ouro", 2), /unexpected story state evidence/);

  const wrongCount = reports();
  const partition = wrongCount[0]![1]!;
  if (partition.kind !== "proof") throw new Error("expected proof");
  partition.proof.partition.count = 1;
  assert.throws(() => verifyStoryStateReports(wrongCount, "ouro", 2), /unexpected story state evidence/);

  const empty = reports();
  for (const shard of empty) {
    const plan = shard[0]!;
    if (plan.kind !== "plan") throw new Error("expected plan");
    plan.stories = [];
    shard.splice(1);
  }
  assert.throws(() => verifyStoryStateReports(empty, "ouro", 2), /empty full story state plan/);
  for (const shard of empty) {
    const plan = shard[0]!;
    if (plan.kind !== "plan") throw new Error("expected plan");
    plan.selection = "";
  }
  assert.doesNotThrow(() => verifyStoryStateReports(empty, "ouro", 2));
});
