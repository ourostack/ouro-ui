export { stateGroupCount, verifyStateShares };
export type { StateProof };

import type { StatePartition } from "./state-check.ts";

interface StateProof {
  partition: StatePartition;
  targets: string[];
  shared: { path: string; targets: string[] | null }[];
}

const stateGroupCount = (count: number) => Math.max(1, Math.floor(count / 2));
const targetList = (targets: string[]) => JSON.stringify([...targets].sort());

function verifyStateShares(shares: StateProof[]): void {
  const count = shares[0]?.partition?.count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) {
    throw new Error("Ouro check: missing state partitions; merge every partition of the same sweep");
  }
  const seen = new Set<number>();
  const groups = new Map<number, string>();
  let initial: string | undefined;
  for (const share of shares) {
    const { index, count: size } = share.partition ?? {};
    if (size !== count || typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || index >= count) {
      throw new Error("Ouro check: invalid state partition; merge every partition of the same sweep");
    }
    if (seen.has(index)) throw new Error(`Ouro check: repeated state partition ${index + 1}/${count}`);
    seen.add(index);
    if (!Array.isArray(share.targets) || !share.targets.every((target) => typeof target === "string") ||
      !Array.isArray(share.shared) || share.shared.some((entry) => typeof entry?.path !== "string" ||
        (entry.targets !== null && (!Array.isArray(entry.targets) || !entry.targets.every((target) => typeof target === "string"))))) {
      throw new Error("Ouro check: invalid state partition evidence; run the sweep again");
    }
    const targets = targetList(share.targets);
    if (initial !== undefined && initial !== targets) {
      throw new Error("Ouro check: state shares saw different initial targets; run this page unsharded to check every state");
    }
    initial = targets;
    const group = index % stateGroupCount(count);
    const shared = JSON.stringify(share.shared.map(({ path, targets: entries }) => {
      const observed = entries === null ? targets : targetList(entries);
      return JSON.stringify([path, observed === targets ? null : observed]);
    }).sort());
    const previous = groups.get(group);
    if (previous !== undefined && previous !== shared) {
      throw new Error("Ouro check: state shares saw different targets in a shared reveal; run this page unsharded to check every state");
    }
    groups.set(group, shared);
  }
  if (seen.size !== count) throw new Error(`Ouro check: missing state partition: received ${seen.size} of ${count}`);
}
