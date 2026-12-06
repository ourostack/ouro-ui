// The corner measure's known gaps (feel/corners-known.json): for each engine and scale, the gap pixels (feel/gaps.mts) each
// story may still have, so the measure fails on a new gap or a grown one while the gaps the fallback cannot close yet stay visible.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** A story's gap pixels at one scale, summed over its corners, states and schemes. */
export type Totals = Record<string, number>;

/** The known file: why the gaps are there, the issue that tracks them, and each engine's budgets by scale and story. */
export interface Known {
  reason: string;
  issue: number;
  budgets: Record<string, Record<string, Totals>>;
}

/** What the measure found against the budgets: stories over theirs (a new story's budget is 0) and stories now under. */
export interface Verdict {
  over: { story: string; scale: number; gaps: number; budget: number }[];
  under: { story: string; scale: number; gaps: number; budget: number }[];
}

export function readKnown(path: string): Known {
  if (!existsSync(path)) return { reason: "", issue: 0, budgets: {} };
  return JSON.parse(readFileSync(path, "utf8")) as Known;
}

/**
 * The stories to measure: each component's first, `extra` ones the first leaves out, and every story `known` lists for the
 * engine, so a budget is always enforced and never a number nothing measures. `all` measures every story.
 */
export function storiesToMeasure(stories: string[], known: Known, engine: string, extra: string[], all: boolean): string[] {
  const listed = new Set(Object.values(known.budgets[engine] ?? {}).flatMap((row) => Object.keys(row)));
  return stories.filter((story, i) => all || story.split("/")[0] !== stories[i - 1]?.split("/")[0] || extra.includes(story) || listed.has(story));
}

/** Sums each story's gap pixels by scale. */
export function totals(findings: { story: string; scale: number; gaps: number }[]): Map<number, Totals> {
  const by = new Map<number, Totals>();
  for (const { story, scale, gaps } of findings) {
    const row = by.get(scale) ?? {};
    row[story] = (row[story] ?? 0) + gaps;
    by.set(scale, row);
  }
  return by;
}

/** Antialiasing differs by a few pixels between runs of the same build, so a known gap may read this share above its budget. */
export const JITTER = 0.005;

/**
 * Judges the measured stories against `known`: a story over its budget (by more than the jitter, and any gap at all in a story with none) fails, and one under it is named so its budget can
 * come down. Only the stories measured at a scale are judged there, so a run of one story says nothing of the rest.
 */
export function judge(known: Known, engine: string, measured: Map<number, Set<string>>, found: Map<number, Totals>): Verdict {
  const verdict: Verdict = { over: [], under: [] };
  for (const [scale, stories] of measured) {
    const budgets = known.budgets[engine]?.[String(scale)] ?? {};
    const gaps = found.get(scale) ?? {};
    for (const story of [...stories].sort()) {
      const got = gaps[story] ?? 0, budget = budgets[story] ?? 0;
      if (got > budget * (1 + JITTER)) verdict.over.push({ story, scale, gaps: got, budget });
      else if (got < budget) verdict.under.push({ story, scale, gaps: got, budget });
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
      const gaps = found.get(scale)?.[story] ?? 0;
      if (gaps > 0) row[story] = gaps;
      else delete row[story];
    }
    scales[String(scale)] = Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  writeFileSync(path, `${JSON.stringify(known, null, 2)}\n`);
}
