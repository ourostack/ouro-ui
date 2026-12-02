export { shardPlan, verifyReportShares, visitOf };
export type { StateVisitProof };

import type { StatePartition } from "./state-check.ts";
import { verifyStateShares, type StateProof } from "./state-proof.ts";

interface StateVisit {
  site: string;
  page: string;
  width: number;
  height: number;
  theme: string;
}

interface StateVisitProof extends StateVisit {
  opening?: string;
  proof: StateProof;
}

interface StateShareReport {
  sizes: [number, number][];
  themes: string[];
  shard?: string;
  stateShard?: string;
  sweepKey?: string;
  statePages?: { site: string; page: string }[];
  stateProofs?: StateVisitProof[];
  shots: StateVisit[];
}

function shardPlan([index, count]: [number, number], sizeCount: number): { includes: (size: number, page: number) => boolean; partition?: StatePartition } {
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || index < 1 || index > count || !Number.isSafeInteger(sizeCount) || sizeCount < 1)
    throw new Error("Ouro check: invalid shard or size count");
  const grouped = count >= 4;
  const groups = grouped ? Math.ceil(count / 4) : count;
  const group = (index - 1) % groups;
  const part = Math.floor((index - 1) / groups);
  const parts = Math.ceil((count - group) / groups);
  return {
    includes: (size, page) => (grouped ? page * sizeCount + size : size + page) % groups === group,
    ...(grouped ? { partition: { index: part, count: parts } } : {}),
  };
}

const visitOf = (s: StateVisit) =>
  JSON.stringify([s.site, s.page, s.width, s.height, s.theme]);

function verifyReportShares(reports: StateShareReport[]): boolean {
  const first = reports[0];
  if (!first) throw new Error("Ouro check: no reports to merge");
  const { sizes, themes } = first;
  const stateShards = reports.some((report) => {
    const match = /^(\d+)\/(\d+)$/.exec(report.shard ?? "");
    return report.stateShard !== undefined || Boolean(match && shardPlan([Number(match[1]), Number(match[2])], sizes.length).partition);
  });
  if (stateShards) {
    const expected = /^(\d+)\/(\d+)$/.exec(first.shard ?? "");
    if (!expected || !Array.isArray(first.statePages) || reports.some((r) => !r.stateShard || !r.shard || !r.sweepKey || !Array.isArray(r.statePages)))
      throw new Error("Ouro check: missing state shard metadata; merge all shards of the same run");
    const total = Number(expected[2]);
    const received = new Set<number>();
    for (const report of reports) {
      const match = /^(\d+)\/(\d+)$/.exec(report.shard!);
      if (!match || Number(match[2]) !== total || report.sweepKey !== first.sweepKey ||
        JSON.stringify([report.sizes, report.themes, report.statePages]) !== JSON.stringify([sizes, themes, first.statePages]))
        throw new Error("Ouro check: state shards must come from the same run");
      const index = Number(match[1]);
      const part = shardPlan([index, total], sizes.length).partition;
      if (!part || report.stateShard !== `${part.index + 1}/${part.count}` || received.has(index))
        throw new Error(`Ouro check: invalid or repeated state shard ${report.shard}`);
      received.add(index);
    }
    if (received.size !== total) throw new Error(`Ouro check: missing state shard: received ${received.size} of ${total}; merge all shards`);
    const visits = new Map<string, StateProof[]>();
    for (const report of reports) {
      if (!Array.isArray(report.stateProofs)) throw new Error("Ouro check: missing state ownership evidence; run and merge every shard again");
      const plan = shardPlan([Number(report.shard!.split("/")[0]), total], sizes.length);
      const part = plan.partition!;
      const shots = new Set(report.shots.map(visitOf));
      if (shots.size !== report.shots.length) throw new Error("Ouro check: repeated state visit; run the sweep again");
      const expectedVisits = new Set(first.statePages.flatMap(({ site, page }, pageIndex) =>
        sizes.flatMap(([width, height], sizeIndex) => plan.includes(sizeIndex, pageIndex)
          ? themes.map((theme) => visitOf({ site, page, width, height, theme })) : [])));
      if (shots.size !== expectedVisits.size || [...expectedVisits].some((visit) => !shots.has(visit))) {
        throw new Error("Ouro check: missing or unexpected page visit in a state shard; run the sweep again");
      }
      const seen = new Set<string>();
      for (const entry of report.stateProofs) {
        if (!entry || !shots.has(visitOf(entry)) || (entry.opening !== undefined && typeof entry.opening !== "string") ||
          entry.proof?.partition?.index !== part.index || entry.proof.partition.count !== part.count) {
          throw new Error("Ouro check: invalid state ownership evidence; run the sweep again");
        }
        const key = JSON.stringify([visitOf(entry), entry.opening ?? null]);
        if (seen.has(key)) throw new Error("Ouro check: repeated state ownership evidence; run the sweep again");
        seen.add(key);
        const shares = visits.get(key) ?? [];
        shares.push(entry.proof);
        visits.set(key, shares);
      }
      for (const shot of report.shots) {
        if (!seen.has(JSON.stringify([visitOf(shot), null]))) {
          throw new Error("Ouro check: missing state ownership evidence for a page visit; run the sweep again");
        }
      }
    }
    for (const shares of visits.values()) verifyStateShares(shares);
  }
  return stateShards;
}
