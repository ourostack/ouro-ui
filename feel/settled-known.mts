// The settled-stillness check's known findings (feel/settled-known.json): each element a story still moves after it has settled,
// with why and the issue that tracks it, so the check fails on a new move while the existing ones stay visible.
import { existsSync, readFileSync } from "node:fs";
import type { Move } from "./transition-check.ts";

/** One known finding: an element that moves after `story` settles. */
export interface KnownMove {
  story: string;
  /** The moving element's path, as the report names it. */
  element: string;
  /** The engines it shows in; absent when it shows in every one. */
  engines?: string[];
  reason: string;
  issue: number;
  /** The move shows only on some runs, so a run that does not see it leaves the entry in place. */
  sometimes?: boolean;
}

/** One element a run saw move: the first of its moves and how many there were. */
export interface Finding {
  engine: string;
  story: string;
  interaction: string;
  target: string;
  element: string;
  frame: number;
  atMs: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  moves: number;
}

export function readKnown(path: string): KnownMove[] {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as { known: KnownMove[] }).known : [];
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Each moving element once, with its first move, and not at all when an ancestor of it moved in the same run: the ancestor's
 * move is the cause, and listing every descendant would bury it.
 */
export function findings(engine: string, run: { story: string; interaction: string; target?: string; moves: Move[] }): Finding[] {
  const first = new Map<string, Finding>();
  for (const move of run.moves) {
    const seen = first.get(move.element);
    if (seen) seen.moves++;
    else first.set(move.element, { engine, story: run.story, interaction: run.interaction, target: run.target ?? "", element: move.element, frame: move.frame, atMs: move.atMs, dx: round(move.dx), dy: round(move.dy), dw: round(move.dw), dh: round(move.dh), moves: 1 });
  }
  return [...first.values()].filter((finding) => ![...first.keys()].some((other) => other !== finding.element && finding.element.startsWith(`${other}>`)));
}

/** Whether `entry` covers `finding`. */
const covers = (entry: KnownMove, finding: Finding) => entry.story === finding.story && entry.element === finding.element && (!entry.engines || entry.engines.includes(finding.engine));

/**
 * Judges a run against the known findings: a finding no entry covers is new, and an entry no finding matches, for a story the
 * run measured in an engine the run used, is stale, unless it says it shows only sometimes.
 */
export function judge(known: KnownMove[], found: Finding[], measured: { engine: string; story: string }[]) {
  const fresh = found.filter((finding) => !known.some((entry) => covers(entry, finding)));
  const stale = known.filter(
    (entry) =>
      !entry.sometimes &&
      measured.some((run) => run.story === entry.story && (!entry.engines || entry.engines.includes(run.engine))) &&
      !found.some((finding) => covers(entry, finding)),
  );
  return { fresh, stale };
}
