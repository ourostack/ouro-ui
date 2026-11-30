// The corner measure's known gaps (feel/corners-known.json): for each engine and scale, the differing pixels each story may
// still have, so the measure fails on a new gap or a grown one while the gaps the fallback cannot close yet stay visible.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** A story's differing pixels at one scale, summed over its corners, states and schemes. */
export type Totals = Record<string, number>;

/** The known file: why the gaps are there, the issue that tracks them, and each engine's budgets by scale and story. */
export interface Known {
  reason: string;
  issue: number;
  budgets: Record<string, Record<string, Totals>>;
}

/** What the measure found against the budgets: stories over theirs (a new story's budget is 0) and stories now under. */
export interface Verdict {
  over: { story: string; scale: number; pixels: number; budget: number }[];
  under: { story: string; scale: number; pixels: number; budget: number }[];
}

export function readKnown(path: string): Known {
  if (!existsSync(path)) return { reason: "", issue: 0, budgets: {} };
  return JSON.parse(readFileSync(path, "utf8")) as Known;
}

/** Sums each story's differing pixels by scale. */
export function totals(findings: { story: string; scale: number; pixels: number }[]): Map<number, Totals> {
  const by = new Map<number, Totals>();
  for (const { story, scale, pixels } of findings) {
    const row = by.get(scale) ?? {};
    row[story] = (row[story] ?? 0) + pixels;
    by.set(scale, row);
  }
  return by;
}

/**
 * Judges the measured stories against `known`: a story over its budget fails, and one under it is named so its budget can
 * come down. Only the stories measured at a scale are judged there, so a run of one story says nothing of the rest.
 */
export function judge(known: Known, engine: string, measured: Map<number, Set<string>>, found: Map<number, Totals>): Verdict {
  const verdict: Verdict = { over: [], under: [] };
  for (const [scale, stories] of measured) {
    const budgets = known.budgets[engine]?.[String(scale)] ?? {};
    const pixels = found.get(scale) ?? {};
    for (const story of [...stories].sort()) {
      const got = pixels[story] ?? 0, budget = budgets[story] ?? 0;
      if (got > budget) verdict.over.push({ story, scale, pixels: got, budget });
      else if (got < budget) verdict.under.push({ story, scale, pixels: got, budget });
    }
  }
  return verdict;
}

/** Writes the budgets this run measured into `path`, replacing the measured scales' stories and keeping the rest. */
export function writeKnown(path: string, engine: string, measured: Map<number, Set<string>>, found: Map<number, Totals>): void {
  const known = readKnown(path);
  const scales = (known.budgets[engine] ??= {});
  for (const [scale, stories] of measured) {
    const row = { ...scales[String(scale)] };
    for (const story of stories) {
      const pixels = found.get(scale)?.[story] ?? 0;
      if (pixels > 0) row[story] = pixels;
      else delete row[story];
    }
    scales[String(scale)] = Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  writeFileSync(path, `${JSON.stringify(known, null, 2)}\n`);
}
