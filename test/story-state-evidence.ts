import type { StateProof } from "../registry/ouro/check/state-proof.ts";
import type { StatePartition } from "../registry/ouro/check/state-check.ts";

export type StoryStateSuite = "ouro" | "nova";
export type StoryStateVisit = { width: number; height: number; scheme: "light" | "dark" };

export const storyStateVisits: Record<StoryStateSuite, readonly StoryStateVisit[]> = {
  ouro: [
    { width: 390, height: 844, scheme: "light" },
    { width: 390, height: 844, scheme: "dark" },
    { width: 1280, height: 800, scheme: "light" },
    { width: 1280, height: 800, scheme: "dark" },
  ],
  nova: [
    { width: 1280, height: 800, scheme: "light" },
    { width: 2560, height: 1440, scheme: "light" },
    { width: 1280, height: 800, scheme: "dark" },
    { width: 2560, height: 1440, scheme: "dark" },
  ],
};

export interface StoryStatePlan {
  kind: "plan";
  suite: StoryStateSuite;
  shard: { index: number; count: number };
  selection: string | null;
  stories: { id: string; count: number }[];
}

export interface StoryStateEvidence {
  suite: StoryStateSuite;
  story: string;
  visit: StoryStateVisit;
}

export type StoryStateRecord = StoryStatePlan | (StoryStateEvidence & { kind: "proof"; proof: StateProof });

export function storyStatePlan(
  suite: StoryStateSuite,
  shard: StoryStatePlan["shard"],
  selection: string | null,
  work: readonly { id: string; partition: StatePartition }[],
): StoryStatePlan {
  return {
    kind: "plan",
    suite,
    shard,
    selection,
    stories: work.filter(({ partition }) => partition.index === 0).map(({ id, partition }) => ({ id, count: partition.count })),
  };
}
