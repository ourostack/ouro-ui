// Ouro Feel's report: judges each case's runs against its limits, and writes them as JSON, Markdown
// and HTML. It holds counts, timings, element selectors and bounded geometry, never page content.
import { basename } from "node:path";
import type { FeelCaseSpec } from "./cases.ts";
import { motionLimit } from "./motion-critic.ts";
import type { ReadingChromeFinding, RunResult } from "./probe/probe.ts";

export type Engine = "wkwebview" | "webkit" | "chromium";

/** One run of one case in one engine, as the runner collected it. */
export interface Run extends Omit<RunResult, "case"> {
  /** The engine's version: WebKit's bundle version in the WKWebView host, the browser's in Playwright. */
  engineVersion: string;
  os: string;
  /** The picture of the page at the end of the run. */
  shot: string;
}

/** One measure across a case's runs. */
export interface MeasureEntry {
  unit: "px" | "ms" | "count";
  /** The value of every run that reported it, in run order, so an app's gate can take its own medians and bands. */
  runs: number[];
  /** The median of the runs; left out when no run reported it. */
  median?: number;
  /** The smallest and largest run; left out when no run reported it. */
  spread?: [number, number];
  limit?: number;
  /** Whether it is within its limit; left out with no limit, or with no run that reported it (no verdict). */
  pass?: boolean;
  /** Why a run left it unmeasured, its probe finding the source blind (`RunResult.unmeasured`): never read as 0, and with a limit, a fail. */
  unmeasured?: string;
}

/** One case in one engine: the shape of each entry in feel-report.json. */
export interface ReportEntry {
  case: string;
  component: string;
  engine: Engine;
  engineVersion: string;
  os: string;
  settled: boolean;
  measures: Record<string, MeasureEntry>;
  /** Motion findings from each run, in run order. */
  motionDetails?: NonNullable<RunResult["motionDetails"]>[];
  /** Findings from each run, in run order; null means that run supplied no details. */
  details?: Array<RunResult["details"] | null>;
  evidence: NonNullable<RunResult["evidence"]>[];
  evidenceOmitted: NonNullable<RunResult["evidenceOmitted"]>[];
  pass: boolean;
  shots: string[];
  /** Unjudged geometry details retain the run that produced them; the named counts above are judged. */
  chrome?: (ReadingChromeFinding & { run: number })[];
}

/**
 * Measures the probe reports only when a run gives it something to measure: the refresh and late frames need 30 gaps between
 * frames, and the input-to-motion measures a wheel event that moved the list. A limit on one that no run reported has no verdict.
 */
export const OCCASIONAL = new Set(["refreshMs", "lateFrames", "inputToMotionP95Ms", "inputToMotionMaxMs", "inputToMotionP95Frames", "inputToMotionMaxFrames"]);

/** A time measure, judged on the median of its runs; every other measure is a count or a distance, judged on every run. */
export function isTime(name: string): boolean {
  return name.endsWith("Ms");
}

export function unitOf(name: string): MeasureEntry["unit"] {
  return name.endsWith("Px") ? "px" : isTime(name) ? "ms" : "count";
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Judges a case's runs: a count or distance passes when no run is over its limit, a time when the median is not. */
export function judge(spec: FeelCaseSpec, engine: Engine, runs: Run[]): ReportEntry {
  if (runs.length === 0) throw new Error(`${spec.name} has no runs to judge.`);
  const reported = [...new Set(runs.flatMap((run) => Object.keys(run.measures)))];
  const blind = new Map(runs.flatMap((run) => Object.entries(run.unmeasured ?? {})).reverse());
  const missing = Object.keys(spec.limits).filter((name) => !reported.includes(name) && !OCCASIONAL.has(name) && !blind.has(name));
  if (missing.length > 0) throw new Error(`${spec.name} has a limit on ${missing.join(", ")}, which the probe did not measure.`);
  const names = [...new Set([...reported, ...Object.keys(spec.limits), ...blind.keys()])];
  const measures: Record<string, MeasureEntry> = {};
  for (const name of names) {
    const values = runs.flatMap((run) => (run.measures[name] === undefined ? [] : [run.measures[name]]));
    const entry: MeasureEntry = values.length === 0 ? { unit: unitOf(name), runs: values } : { unit: unitOf(name), runs: values, median: median(values), spread: [Math.min(...values), Math.max(...values)] };
    const unmeasured = runs.find((run) => run.unmeasured?.[name] !== undefined)?.unmeasured![name];
    if (unmeasured !== undefined) entry.unmeasured = unmeasured;
    const limit = motionLimit(name, spec.limits[name]);
    if (limit !== undefined) {
      entry.limit = limit;
      // A limit holds on every run: one that a run left unmeasured fails, so a gate never passes on what it did not see.
      if (unmeasured !== undefined) entry.pass = false;
      else if (values.length > 0) entry.pass = isTime(name) ? entry.median! <= limit : values.every((value) => value <= limit);
    }
    measures[name] = entry;
  }
  const settled = runs.every((run) => run.settled);
  return {
    case: spec.name,
    component: spec.component,
    engine,
    engineVersion: runs[0]!.engineVersion,
    os: runs[0]!.os,
    settled,
    measures,
    ...(runs.some((run) => run.motionDetails !== undefined) ? { motionDetails: runs.map((run) => run.motionDetails ?? []) } : {}),
    ...(runs.some((run) => run.details !== undefined) ? { details: runs.map((run) => run.details ?? null) } : {}),
    evidence: runs.map((run) => run.evidence ?? {}),
    evidenceOmitted: runs.map((run) => run.evidenceOmitted ?? {}),
    pass: settled && Object.values(measures).every((entry) => entry.pass !== false),
    shots: runs.map((run) => basename(run.shot)),
    ...(runs.some((run) => run.chrome !== undefined) ? { chrome: runs.flatMap((run, index) => (run.chrome ?? []).map((finding) => ({ ...finding, run: index + 1 }))) } : {}),
  };
}

/** What each measure means, in a few words, for people reading the report. */
export const LABELS: Record<string, string> = {
  motionProperties: "Observed animations using properties other than transform or opacity",
  motionDurations: "Observed animation durations unlike Ouro tokens",
  motionEasing: "Observed animation easings unlike Ouro tokens",
  motionFrequent: "Observed frequent-interaction durations not matching a token at or under fast",
  motionReduced: "Observed reduced-motion animations using properties other than opacity",
  motionKeyboard: "Observed animations following keyboard input, including typing",
  motionGesture: "Sampled pointer movements not followed 1:1",
  motionInterruption: "Sampled interruptions that did not stop in place",
  motionSettleJumps: "Settles that jumped instead of moving: most of the way in one frame, or a jump onto the release",
  motionHardCuts: "Pictures that hard cut to another in one frame, with no fade or movement between them",
  frameStripAspectMismatches: "Square vertical frame-strip playback viewports rendered at a rectangular aspect ratio",
  frameStripFrameBleeds: "Vertical frame-strip playback viewports exposing multiple frames, wrong frame scale, or an inter-frame seam",
  hoverBridgeGaps: "Hover-revealed triggers that dismiss along the pointer corridor from their painted target or block hits on arrival",
  unreachableTriggers: "Hover-revealed triggers that keyboard focus traversal from their painted target cannot reveal, reach, or keep focused",
  tooltipOverlaps: "Visible tooltips overlapping their own trigger, sibling controls, or adjacent row content",
  fadeRowShifts: "Tracked rows or row content displaced during reveal, opacity fade-out, or post-fade unmount",
  slidingIndicatorJumps: "Sliding active indicators with a bad start origin or teleport, mid-flight collapse, or misaligned/unsettled end",
  slidingIndicatorKeepsMoving: "Sliding active indicators that lose speed when retargeted",
  frames: "Frames painted",
  blankFrames: "Blank frames: none of 5 points down the list lands on a row",
  blankFramesInset: "Blank frames, strict: no row 40 px inside the view",
  jumps: "Jumps: the reader's row moved 100 px or more in a frame",
  jumpMaxPx: "The biggest jump",
  jumpsStrict: "Strict jumps: moves over 2 px the input did not explain",
  jumpStrictMaxPx: "The biggest strict jump",
  shifts: "Shifts: the reader's row moved 8 px or more in a frame",
  anchorShiftPx: "The jumps, added up",
  anchorMovePx: "How far the reader's row drifted from where it was",
  deadInput: "Wheel events the list took 100 ms or more to move for, or never moved for",
  wheelInputs: "Wheel and trackpad events",
  forcedLayouts: "Forced layouts",
  layoutReads: "Layout reads",
  layoutReadsPerFrame: "Layout reads in the busiest frame",
  rowsMounted: "Rows added to the page",
  longestFrameMs: "The longest frame",
  refreshMs: "The display's refresh: the median gap between frames",
  lateFrames: "Late frames: gaps of 1.5 refreshes or more",
  longFrames: "Long frames: gaps over 50 ms",
  over16Share: "The share of gaps over 16.7 ms",
  inputToMotionP95Ms: "From a wheel event to the frame that moved, 95th percentile",
  inputToMotionMaxMs: "From a wheel event to the frame that moved, at most",
  inputToMotionP95Frames: "Frames from a wheel event to the one that moved, 95th percentile",
  inputToMotionMaxFrames: "Frames from a wheel event to the one that moved, at most",
  inputNeverMoved: "Wheel events the list never moved for",
  inputAtEdge: "Wheel events at the end of the list they turned toward",
  chromeBudgetOver: "Reading panes with chrome over 25% of their visible height",
  chromeOcclusion: "Chrome/content pairs with positive-area overlap",
  paneEdgeMismatch: "Pane edges or facing corners differ",
  nestedSurface: "Nested surface, unbalanced divider or empty chrome band",
  labelGrouping: "A label is nearer another control's icon",
  elevationMismatch: "Surface elevation differs from its level",
  textOffCenter: "Text ink is not vertically centred",
  agentPresence: "Presence indicator on an agent identity",
  opaqueScrollShelf: "Opaque shelf with no separator above or below a scrollport, an opaque layer or fade over scrolling content, or a strip pushing floating glass pills",
  ghostAvatarGutter: "Empty avatar gutter reserves dead space in an avatarless message list",
  floatingPlaneTangent: "Floating composer shares a zero-pixel tangent with, sits wider than, or sits asymmetric against the painted message stream behind it",
  cornerShadowCutoff: "Rounded corner shadow terminates in a hard straight horizontal or vertical cutoff instead of fading smoothly",
  cornerBorderGap: "Rounded corner border stroke visible on both adjacent straight edges drops out along the corner arc",
};

function chromeLines(entry: ReportEntry): string[] {
  return (entry.chrome ?? []).map((finding) =>
    `Run ${finding.run}, ${finding.measure}: ${finding.element} in ${finding.pane}; pane ${finding.paneHeightPx}px; ${
      finding.measure === "chromeBudgetOver"
        ? `chrome ${finding.chromeHeightPx}px (${(finding.share! * 100).toFixed(2)}%, limit 25%)`
        : `content ${finding.content}; overlap ${finding.overlapWidthPx} × ${finding.overlapHeightPx}px`
    }`,
  );
}

const ENGINES: Record<Engine, string> = { wkwebview: "WKWebView", webkit: "Playwright's WebKit", chromium: "Playwright's Chromium" };

/** The engine, its version and the OS, as a person would say it. */
export function engineLine(entry: ReportEntry): string {
  return `${ENGINES[entry.engine]} ${entry.engineVersion}, ${entry.os}`;
}

function value(measure: MeasureEntry, at = measure.median!): string {
  return `${at}${measure.unit === "count" ? "" : ` ${measure.unit}`}`;
}

/** One line that says whether the case passed, and if not, what was over. */
export function passLine(entry: ReportEntry): string {
  const runs = Object.values(entry.measures)[0]?.runs.length ?? 0;
  const where = `${entry.case} in ${engineLine(entry)}, ${runs} run${runs === 1 ? "" : "s"}`;
  const unjudged = Object.entries(entry.measures).filter(([, measure]) => measure.limit !== undefined && measure.pass === undefined).map(([name]) => name);
  if (entry.pass && unjudged.length > 0) return `✓ Pass: ${where}. Every measure a run reported is within its limit; no run measured ${unjudged.join(", ")}, so ${unjudged.length === 1 ? "it has" : "they have"} no verdict.`;
  if (entry.pass) return `✓ Pass: ${where}. Every judged measure is within its limit.`;
  const over = Object.entries(entry.measures)
    .filter(([, measure]) => measure.pass === false)
    .map(([name, measure]) =>
      measure.unmeasured !== undefined ? `${name} unmeasured (${measure.unmeasured})` : `${name} ${value(measure, isTime(name) ? measure.median : measure.spread![1])} (limit ${value(measure, measure.limit)})`,
    );
  return `✗ Fail: ${where}. ${[entry.settled ? "" : "It never came to rest", ...over].filter(Boolean).join("; ")}.`;
}

function caption(entry: ReportEntry, does: string | undefined): string {
  return `${ENGINES[entry.engine]} at the end of run ${entry.shots.length}.${does ? ` ${does}` : ""}`;
}

/** Whether a judged measure passed, was over, or had no run to judge. */
function result(entry: MeasureEntry): string {
  return entry.pass === undefined ? "no verdict" : entry.pass ? "✓ pass" : entry.unmeasured !== undefined ? "✗ unmeasured" : "✗ over";
}

function shown(entry: MeasureEntry): string {
  if (entry.runs.length === 0) return entry.unmeasured === undefined ? "not measured" : `unmeasured: ${entry.unmeasured}`;
  const [min, max] = entry.spread!;
  return entry.runs.length > 1 ? `${value(entry)} [${min}–${max}]` : value(entry);
}

function split(entry: ReportEntry): [[string, MeasureEntry][], [string, MeasureEntry][]] {
  const all = Object.entries(entry.measures);
  return [all.filter(([, measure]) => measure.limit !== undefined), all.filter(([, measure]) => measure.limit === undefined)];
}

/** The report in Markdown, for a job summary: a pass line per case, then what was judged and what was only reported. */
export function markdown(entries: ReportEntry[], does: Record<string, string> = {}): string {
  const lines = ["## Ouro Feel", ""];
  for (const entry of entries) {
    const [judged, reported] = split(entry);
    lines.push(`### ${entry.case} (${entry.component})`, "", `**${passLine(entry)}**`, "");
    if (does[entry.case]) lines.push(does[entry.case]!, "");
    lines.push(
      "| Judged | Measure | Value | Limit | Result |",
      "| --- | --- | --- | --- | --- |",
      ...judged.map(([name, measure]) => `| ${LABELS[name] ?? name} | \`${name}\` | ${shown(measure)} | ${value(measure, measure.limit)} | ${result(measure)} |`),
      "",
      ...chromeLines(entry).map((line) => `- ${line}`),
      "",
      ...(reported.length ? ["| Reported | Measure | Value |", "| --- | --- | --- |", ...reported.map(([name, measure]) => `| ${LABELS[name] ?? name} | \`${name}\` | ${shown(measure)} |`), ""] : []),
      ...(entry.motionDetails?.flatMap((run, index) => run.map((finding) => `- Run ${index + 1}, ${finding.measure}, ${finding.element}: ${finding.detail}`)) ?? []),
      `Values are the median of the runs, with the range in brackets. A count or a distance fails if any run is over its limit; a time, on the median.`,
      "",
    );
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n")}`;
}

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** The report as a page: a pass line per case, its measures, and a captioned picture of its last frame. */
export function html(entries: ReportEntry[], does: Record<string, string> = {}): string {
  const row = ([name, measure]: [string, MeasureEntry]) =>
    `<tr class="${measure.pass === false ? "over" : ""}"><td>${escape(LABELS[name] ?? name)}<br><code>${escape(name)}</code></td><td>${escape(shown(measure))}</td>${
      measure.limit === undefined ? "" : `<td>${escape(value(measure, measure.limit))}</td><td>${result(measure)}</td>`
    }</tr>`;
  const sections = entries.map((entry) => {
    const [judged, reported] = split(entry);
    return `<section>
<h2>${escape(entry.case)} <small>${escape(entry.component)}</small></h2>
<p class="verdict ${entry.pass ? "pass" : "fail"}">${escape(passLine(entry))}</p>
${does[entry.case] ? `<p>${escape(does[entry.case]!)}</p>` : ""}
<div class="row"><div>
<table><caption>Judged</caption><thead><tr><th>Measure</th><th>Value</th><th>Limit</th><th>Result</th></tr></thead><tbody>
${judged.map(row).join("\n")}
</tbody></table>
${reported.length ? `<table><caption>Reported</caption><thead><tr><th>Measure</th><th>Value</th></tr></thead><tbody>
${reported.map(row).join("\n")}
</tbody></table>` : ""}
${entry.motionDetails?.flatMap((run, index) => run.map((finding) => `<p>Run ${index + 1}, ${escape(finding.measure)}, ${escape(finding.element)}: ${escape(finding.detail)}</p>`)).join("\n") ?? ""}
<p class="note">Values are the median of the runs, with the range in brackets. A count or a distance fails if any run is over its limit; a time, on the median.</p>
${entry.chrome?.length ? `<ul>${chromeLines(entry).map((line) => `<li>${escape(line)}</li>`).join("")}</ul>` : ""}
</div>
<figure><img src="${escape(entry.shots.at(-1)!)}" alt="${escape(caption(entry, does[entry.case]))}"><figcaption>${escape(caption(entry, does[entry.case]))}</figcaption></figure></div>
</section>`;
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ouro Feel report</title>
<style>
body { font: 15px/1.5 system-ui, sans-serif; margin: 32px; color: #1a1a1a; max-width: 1200px; }
h1 { font-size: 24px; margin-bottom: 0; } .lede { color: #555; margin-top: 4px; }
h2 { font-size: 19px; margin: 28px 0 8px; } small { color: #666; font-weight: normal; }
.verdict { font-size: 17px; font-weight: 600; padding: 10px 14px; border-radius: 8px; }
.verdict.pass { background: #e6f4ea; color: #0a5c26; } .verdict.fail { background: #fde8e8; color: #9b1c14; }
.row { display: flex; gap: 32px; align-items: flex-start; flex-wrap: wrap; }
table { border-collapse: collapse; margin-bottom: 16px; } caption { text-align: start; font-weight: 600; padding: 4px 0; }
th, td { text-align: start; padding: 5px 12px; border-bottom: 1px solid #e3e3e3; vertical-align: top; } th { color: #555; font-weight: 500; }
td code { color: #666; font-size: 12px; } tr.over td { background: #fde8e8; } .note { color: #666; font-size: 13px; max-width: 560px; }
figure { margin: 0; max-width: 520px; } img { width: 100%; border: 1px solid #ccc; border-radius: 8px; } figcaption { color: #555; font-size: 13px; margin-top: 6px; }
</style></head>
<body><h1>Ouro Feel</h1>
<p class="lede">How an Ouro app feels in real use, measured in the engine it ships in.</p>
${sections.join("\n")}
</body></html>
`;
}
