/** Bounding box in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TooltipFadeMeasure = "tooltipOverlaps" | "fadeRowShifts";
export type OverlapRelation = "trigger" | "sibling-control" | "row-content";
export type DisplacementPhase = "reveal" | "fade" | "post-fade";

/** Named geometry entry for a trigger, sibling control, row, or row content element. */
export interface NamedBox {
  id: string;
  box: Box;
}

/** One sampled animation frame of tracked row boxes and the fading surface's opacity. */
export interface FadeFrameSample {
  frame: number;
  atMs: number;
  phase: DisplacementPhase;
  /** Computed opacity of the fading bar/tooltip surface (`0` once hidden or unmounted). */
  surfaceOpacity: number;
  /** Whether the fading surface is currently connected and visibly painted. */
  surfaceVisible: boolean;
  /** Tracked row (and/or row content) boxes on this frame, keyed by stable id. */
  rows: readonly NamedBox[];
}

/** Complete observation for one tooltip + fade microinteraction. */
export interface TooltipFadeObservation {
  /** Structural identifier for reports (never page text). */
  id: string;
  /** Visible tooltip bounding box while open, or null if no tooltip became visibly painted. */
  tooltipBox: Box | null;
  /** Tooltip computed opacity when sampled (`0` if absent). */
  tooltipOpacity: number;
  /** Trigger element box that owns the tooltip, if present. */
  trigger?: NamedBox | null | undefined;
  /** Sibling interactive controls in the same bar/group (excluding the trigger itself). */
  siblingControls?: readonly NamedBox[] | undefined;
  /** Visible row content / text line boxes that the tooltip must not cover. */
  rowContents?: readonly NamedBox[] | undefined;
  /** Baseline row boxes captured at rest BEFORE the reveal/hover interaction. */
  baselineRows: readonly NamedBox[];
  /** Sampled frames across reveal, fade-out, and post-fade settle. */
  frames: readonly FadeFrameSample[];
}

/** Tuning thresholds for {@link judgeTooltipAndFade}. */
export interface TooltipFadeOptions {
  /** Overlaps strictly greater than this many CSS px on both axes count as a collision (matches `feel/overlaps.ts`). Defaults to `1`. */
  minOverlapPx?: number | undefined;
  /** Row box shifts of at least this many CSS px on any side count as displacement (matches `feel/transition-check.ts`). Defaults to `0.5`. */
  rowShiftThresholdPx?: number | undefined;
  /** Minimum tooltip opacity to count as visibly painted. Defaults to `0.1`. */
  minTooltipOpacity?: number | undefined;
  /** Minimum opacity observed before fade-out to confirm the fading surface actually appeared. Defaults to `0.5`. */
  minSurfacePeakOpacity?: number | undefined;
}

/** One detected tooltip-overlap or row-displacement finding. */
export interface TooltipFadeFinding {
  measure: TooltipFadeMeasure;
  target: string;
  /** Present on `tooltipOverlaps`: what the tooltip collided with. */
  relation?: OverlapRelation;
  /** Present on `fadeRowShifts`: phase in which the largest shift occurred. */
  phase?: DisplacementPhase;
  /** Structural id of the collided element or displaced row. */
  element: string;
  measurements: Record<string, number>;
}

/** Diagnostic record when a measure could not be judged. */
export interface TooltipFadeSkipped {
  target: string;
  measure: TooltipFadeMeasure;
  reason: string;
}

/** Full result returned by {@link judgeTooltipAndFade}. */
export interface TooltipFadeResult {
  /** Per-measure finding counts; omitted when unmeasured (never silently reported as `0`). */
  measures: Partial<Record<TooltipFadeMeasure, number>>;
  unmeasured: Partial<Record<TooltipFadeMeasure, string>>;
  findings: TooltipFadeFinding[];
  measured: Record<TooltipFadeMeasure, number>;
  skipped: TooltipFadeSkipped[];
}

type ResolvedOptions = { [K in keyof TooltipFadeOptions]-?: NonNullable<TooltipFadeOptions[K]> };

/** Same 1 CSS px edge-touch tolerance as `feel/overlaps.ts` (`OVERLAP_PX`). */
export const TOOLTIP_OVERLAP_PX = 1;
/** Same 0.5 CSS px rounding tolerance as `feel/transition-check.ts` (`THRESHOLD`). */
export const ROW_SHIFT_THRESHOLD_PX = 0.5;

const DEFAULTS: ResolvedOptions = {
  minOverlapPx: TOOLTIP_OVERLAP_PX,
  rowShiftThresholdPx: ROW_SHIFT_THRESHOLD_PX,
  minTooltipOpacity: 0.1,
  minSurfacePeakOpacity: 0.5,
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Intersection box of `a` and `b` when wider and taller than `minOverlapPx`, else null. */
export function boxOverlap(a: Box, b: Box, minOverlapPx = TOOLTIP_OVERLAP_PX): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > minOverlapPx && height > minOverlapPx ? { x, y, width, height } : null;
}

/** Signed geometry delta between `before` and `after`, or null when every side stays below `thresholdPx`. */
export function boxShift(
  before: Box,
  after: Box,
  thresholdPx = ROW_SHIFT_THRESHOLD_PX,
): { dx: number; dy: number; dw: number; dh: number; maxPx: number } | null {
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const dw = after.width - before.width;
  const dh = after.height - before.height;
  const maxPx = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw), Math.abs(dh));
  return maxPx >= thresholdPx ? { dx: round2(dx), dy: round2(dy), dw: round2(dw), dh: round2(dh), maxPx: round2(maxPx) } : null;
}

/**
 * Judges tooltip-overlap and fade-displacement observations:
 * - `tooltipOverlaps`: checks whether a visible tooltip overlaps its own trigger, sibling controls, or adjacent row
 *   content/text lines by more than `minOverlapPx` (1 CSS px) on both axes (covering the overlay-layer boundary that
 *   same-layer overlap checks intentionally exclude).
 * - `fadeRowShifts`: checks whether any tracked row or row content box shifts by `>= rowShiftThresholdPx`
 *   (0.5 CSS px) in `x`, `y`, `width`, or `height` during reveal, mid-fade frames, or post-fade unmount/settle.
 *
 * Positive visibility and missing-data controls report `unmeasured` when no visible tooltip appeared, no rows were
 * tracked, or the fading surface never completed a visible -> fading/gone lifecycle.
 */
export function judgeTooltipAndFade(
  observations: readonly TooltipFadeObservation[],
  userOptions: TooltipFadeOptions = {},
): TooltipFadeResult {
  const options: ResolvedOptions = {
    minOverlapPx: userOptions.minOverlapPx ?? DEFAULTS.minOverlapPx,
    rowShiftThresholdPx: userOptions.rowShiftThresholdPx ?? DEFAULTS.rowShiftThresholdPx,
    minTooltipOpacity: userOptions.minTooltipOpacity ?? DEFAULTS.minTooltipOpacity,
    minSurfacePeakOpacity: userOptions.minSurfacePeakOpacity ?? DEFAULTS.minSurfacePeakOpacity,
  };

  const findings: TooltipFadeFinding[] = [];
  const skipped: TooltipFadeSkipped[] = [];
  const measured: Record<TooltipFadeMeasure, number> = {
    tooltipOverlaps: 0,
    fadeRowShifts: 0,
  };

  if (!observations || observations.length === 0) {
    const reason = "no tooltip-fade observations provided";
    return {
      measures: {},
      unmeasured: { tooltipOverlaps: reason, fadeRowShifts: reason },
      findings,
      measured,
      skipped,
    };
  }

  for (const obs of observations) {
    // 1. Tooltip overlap check (requires visibly painted tooltip + at least one candidate to compare against).
    const tooltipVisible =
      obs.tooltipBox !== null &&
      obs.tooltipBox.width > 0 &&
      obs.tooltipBox.height > 0 &&
      obs.tooltipOpacity >= options.minTooltipOpacity;
    const candidates: Array<{ relation: OverlapRelation; item: NamedBox }> = [
      ...(obs.trigger ? [{ relation: "trigger" as const, item: obs.trigger }] : []),
      ...(obs.siblingControls ?? []).map((item) => ({ relation: "sibling-control" as const, item })),
      ...(obs.rowContents ?? []).map((item) => ({ relation: "row-content" as const, item })),
    ];

    if (!tooltipVisible) {
      skipped.push({ target: obs.id, measure: "tooltipOverlaps", reason: "no visible tooltip observed" });
    } else if (candidates.length === 0) {
      skipped.push({ target: obs.id, measure: "tooltipOverlaps", reason: "no trigger, sibling controls, or row content provided to compare" });
    } else {
      measured.tooltipOverlaps++;
      for (const { relation, item } of candidates) {
        const hit = boxOverlap(obs.tooltipBox!, item.box, options.minOverlapPx);
        if (!hit) continue;
        findings.push({
          measure: "tooltipOverlaps",
          target: obs.id,
          relation,
          element: item.id,
          measurements: {
            overlapWidthPx: round2(hit.width),
            overlapHeightPx: round2(hit.height),
            overlapAreaPx: round2(hit.width * hit.height),
            tooltipOpacity: round2(obs.tooltipOpacity),
          },
        });
      }
    }

    // 2. Row displacement across reveal, fade frames, and post-fade settle.
    if (obs.baselineRows.length === 0) {
      skipped.push({ target: obs.id, measure: "fadeRowShifts", reason: "no baseline rows tracked" });
    } else if (obs.frames.length === 0) {
      skipped.push({ target: obs.id, measure: "fadeRowShifts", reason: "no fade lifecycle frames sampled" });
    } else {
      const peakOpacity = Math.max(...obs.frames.map((f) => (f.surfaceVisible ? f.surfaceOpacity : 0)));
      const sawFadeOrEnd = obs.frames.some(
        (f) => f.phase !== "reveal" && (!f.surfaceVisible || f.surfaceOpacity < peakOpacity - 0.05),
      );
      if (peakOpacity < options.minSurfacePeakOpacity) {
        skipped.push({
          target: obs.id,
          measure: "fadeRowShifts",
          reason: `fading surface never reached visible opacity >= ${options.minSurfacePeakOpacity}`,
        });
      } else if (!sawFadeOrEnd) {
        skipped.push({
          target: obs.id,
          measure: "fadeRowShifts",
          reason: "fading surface never faded or exited during sampled frames",
        });
      } else {
        measured.fadeRowShifts++;
        const baselineById = new Map(obs.baselineRows.map((row) => [row.id, row.box]));
        const firstFadeRows = new Map<string, Box>();
        // Record the worst shift per (row id, phase) against baseline (and against reveal/fade for post-fade unmount snaps).
        const worst = new Map<
          string,
          { rowId: string; phase: DisplacementPhase; shift: NonNullable<ReturnType<typeof boxShift>>; frame: number; atMs: number }
        >();

        for (const sample of obs.frames) {
          for (const row of sample.rows) {
            if (sample.phase === "reveal" && !firstFadeRows.has(row.id)) firstFadeRows.set(row.id, row.box);
            const refs = [baselineById.get(row.id), sample.phase === "post-fade" ? firstFadeRows.get(row.id) : undefined];
            for (const ref of refs) {
              if (!ref) continue;
              const shift = boxShift(ref, row.box, options.rowShiftThresholdPx);
              if (!shift) continue;
              const key = `${row.id}::${sample.phase}`;
              const prev = worst.get(key);
              if (!prev || shift.maxPx > prev.shift.maxPx) {
                worst.set(key, { rowId: row.id, phase: sample.phase, shift, frame: sample.frame, atMs: round2(sample.atMs) });
              }
            }
          }
        }

        for (const entry of worst.values()) {
          findings.push({
            measure: "fadeRowShifts",
            target: obs.id,
            phase: entry.phase,
            element: entry.rowId,
            measurements: {
              dx: entry.shift.dx,
              dy: entry.shift.dy,
              dw: entry.shift.dw,
              dh: entry.shift.dh,
              maxShiftPx: entry.shift.maxPx,
              frame: entry.frame,
              atMs: entry.atMs,
            },
          });
        }
      }
    }
  }

  const measures: Partial<Record<TooltipFadeMeasure, number>> = {};
  const unmeasured: Partial<Record<TooltipFadeMeasure, string>> = {};
  for (const measure of ["tooltipOverlaps", "fadeRowShifts"] as const) {
    if (measured[measure] > 0) {
      measures[measure] = findings.filter((item) => item.measure === measure).length;
    } else {
      unmeasured[measure] = skipped.find((entry) => entry.measure === measure)?.reason ?? "no observations measured";
    }
  }

  return { measures, unmeasured, findings, measured, skipped };
}

/** Minimal structural Playwright-like page interface for live browser probing without adding dependencies. */
export interface TooltipFadePage {
  mouse: { move(x: number, y: number): Promise<void> };
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
}

/** Selector specification for probing tooltip overlap and row fade displacement on a live browser page. */
export interface TooltipFadeProbeSpec {
  id: string;
  /** Selector for the row/target to hover first to reveal the fading surface (e.g. action bar). */
  revealTargetSelector: string;
  /** Selector for the fading surface (e.g. beside action bar or tooltip wrapper). */
  fadingSurfaceSelector: string;
  /** Selector for the trigger inside the revealed surface whose hover opens the tooltip. */
  tooltipTriggerSelector: string;
  /** Selector for the tooltip element once open (defaults to `[role="tooltip"]`). */
  tooltipSelector?: string | undefined;
  /** Optional selector for sibling interactive controls inside the revealed bar. */
  siblingControlSelector?: string | undefined;
  /** Selector for tracked rows and/or row content boxes checked for displacement on fade. */
  rowSelector: string;
  /** Optional selector for row content elements checked for tooltip overlap (defaults to `rowSelector`). */
  rowContentSelector?: string | undefined;
  /** Maximum milliseconds to sample fade-out frames after moving the pointer away. Defaults to `450`. */
  fadeSampleMs?: number | undefined;
}

/**
 * Drives reveal -> tooltip hover -> pointer exit + per-frame fade sampling on a live browser page and returns an
 * observation ready for {@link judgeTooltipAndFade}.
 */
export async function probeTooltipAndFadeOnPage(
  page: TooltipFadePage,
  spec: TooltipFadeProbeSpec,
  options: { restPoint?: { x: number; y: number } | undefined } = {},
): Promise<TooltipFadeObservation> {
  const rest = options.restPoint ?? { x: 2, y: 2 };
  const tooltipSelector = spec.tooltipSelector ?? '[role="tooltip"]';
  const rowContentSelector = spec.rowContentSelector ?? spec.rowSelector;
  const fadeSampleMs = spec.fadeSampleMs ?? 450;

  const readRows = () =>
    page.evaluate((sel) => {
      return [...globalThis.document.querySelectorAll(sel)].map((el, i) => {
        const r = el.getBoundingClientRect();
        const id = el.id ? `${el.tagName.toLowerCase()}#${el.id}` : `${el.tagName.toLowerCase()}:${i}`;
        return { id, box: { x: r.x, y: r.y, width: r.width, height: r.height } };
      });
    }, spec.rowSelector);

  const settleFrames = (count = 2) =>
    page.evaluate(
      (n) =>
        new Promise<void>((done) => {
          let left = n;
          const step = () => (--left <= 0 ? done() : globalThis.requestAnimationFrame(step));
          globalThis.requestAnimationFrame(step);
        }),
      count,
    );

  await page.mouse.move(rest.x, rest.y);
  await settleFrames(2);
  const baselineRows = await readRows();

  // Hover reveal target to show the fading bar.
  const targetCenter = await page.evaluate((sel) => {
    const el = globalThis.document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  }, spec.revealTargetSelector);

  if (!targetCenter) {
    return { id: spec.id, tooltipBox: null, tooltipOpacity: 0, baselineRows, frames: [] };
  }

  await page.mouse.move(targetCenter.x, targetCenter.y);
  await settleFrames(3);

  const triggerCenter = await page.evaluate((sel) => {
    const el = globalThis.document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  }, spec.tooltipTriggerSelector);

  if (triggerCenter) {
    await page.mouse.move(triggerCenter.x, triggerCenter.y);
    await settleFrames(4);
  }

  // Capture open tooltip geometry, siblings, row content, and reveal-phase snapshot.
  const revealed = await page.evaluate(
    ({ ttSel, trigSel, sibSel, contentSel, surfSel, rowSel }) => {
      const effectiveOpacity = (el: Element | null) => {
        if (!el || !el.isConnected) return { visible: false, opacity: 0 };
        let op = 1;
        for (let node: Element | null = el; node; node = node.parentElement) {
          const s = globalThis.getComputedStyle(node);
          if (s.display === "none" || s.visibility === "hidden") return { visible: false, opacity: 0 };
          op *= Number(s.opacity);
        }
        const r = el.getBoundingClientRect();
        return { visible: r.width > 0 && r.height > 0 && op > 0, opacity: op };
      };
      const toBox = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const idOf = (el: Element, i: number) =>
        el.id ? `${el.tagName.toLowerCase()}#${el.id}` : `${el.tagName.toLowerCase()}:${i}`;

      const ttEl = globalThis.document.querySelector(ttSel);
      const ttVis = effectiveOpacity(ttEl);
      const trigEl = globalThis.document.querySelector(trigSel);
      const sibEls = sibSel ? [...globalThis.document.querySelectorAll(sibSel)].filter((el) => el !== trigEl) : [];
      const contentEls = [...globalThis.document.querySelectorAll(contentSel)];
      const surfEl = globalThis.document.querySelector(surfSel);
      const surfVis = effectiveOpacity(surfEl);
      const rows = [...globalThis.document.querySelectorAll(rowSel)].map((el, i) => ({ id: idOf(el, i), box: toBox(el) }));

      return {
        tooltipBox: ttEl && ttVis.visible ? toBox(ttEl) : null,
        tooltipOpacity: ttVis.opacity,
        trigger: trigEl ? { id: idOf(trigEl, 0), box: toBox(trigEl) } : null,
        siblingControls: sibEls.map((el, i) => ({ id: idOf(el, i), box: toBox(el) })),
        rowContents: contentEls.map((el, i) => ({ id: idOf(el, i), box: toBox(el) })),
        revealFrame: {
          frame: 0,
          atMs: 0,
          phase: "reveal" as const,
          surfaceOpacity: surfVis.opacity,
          surfaceVisible: surfVis.visible,
          rows,
        },
      };
    },
    {
      ttSel: tooltipSelector,
      trigSel: spec.tooltipTriggerSelector,
      sibSel: spec.siblingControlSelector ?? null,
      contentSel: rowContentSelector,
      surfSel: spec.fadingSurfaceSelector,
      rowSel: spec.rowSelector,
    },
  );

  // Start per-frame fade recorder in page, then move pointer away so every single animation frame through fade & unmount is captured.
  const samplingPromise = page.evaluate(
    ({ surfSel, rowSel, maxMs }) =>
      new Promise<FadeFrameSample[]>((resolve) => {
        const samples: FadeFrameSample[] = [];
        const start = globalThis.performance.now();
        let frame = 1;
        let goneStill = 0;
        const step = () => {
          const now = globalThis.performance.now() - start;
          const surfEl = globalThis.document.querySelector(surfSel);
          let surfaceVisible = false;
          let surfaceOpacity = 0;
          if (surfEl && surfEl.isConnected) {
            let op = 1;
            let hidden = false;
            for (let node: Element | null = surfEl; node; node = node.parentElement) {
              const s = globalThis.getComputedStyle(node);
              if (s.display === "none" || s.visibility === "hidden") {
                hidden = true;
                break;
              }
              op *= Number(s.opacity);
            }
            const r = surfEl.getBoundingClientRect();
            surfaceOpacity = hidden ? 0 : op;
            surfaceVisible = !hidden && r.width > 0 && r.height > 0 && surfaceOpacity > 0.01;
          }
          const rows = [...globalThis.document.querySelectorAll(rowSel)].map((el, i) => {
            const r = el.getBoundingClientRect();
            const id = el.id ? `${el.tagName.toLowerCase()}#${el.id}` : `${el.tagName.toLowerCase()}:${i}`;
            return { id, box: { x: r.x, y: r.y, width: r.width, height: r.height } };
          });
          const phase: DisplacementPhase = surfaceVisible ? "fade" : "post-fade";
          samples.push({ frame: frame++, atMs: now, phase, surfaceOpacity, surfaceVisible, rows });
          if (!surfaceVisible) goneStill++;
          else goneStill = 0;
          if (goneStill >= 4 || now >= maxMs) {
            resolve(samples);
            return;
          }
          globalThis.requestAnimationFrame(step);
        };
        globalThis.requestAnimationFrame(step);
      }),
    { surfSel: spec.fadingSurfaceSelector, rowSel: spec.rowSelector, maxMs: fadeSampleMs },
  );

  await page.mouse.move(rest.x, rest.y);
  const fadeFrames = await samplingPromise;

  return {
    id: spec.id,
    tooltipBox: revealed.tooltipBox,
    tooltipOpacity: revealed.tooltipOpacity,
    trigger: revealed.trigger,
    siblingControls: revealed.siblingControls,
    rowContents: revealed.rowContents,
    baselineRows,
    frames: [revealed.revealFrame, ...fadeFrames],
  };
}
