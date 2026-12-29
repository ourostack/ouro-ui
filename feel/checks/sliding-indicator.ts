/** Bounding box in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SlidingIndicatorMeasure = "slidingIndicatorJumps" | "slidingIndicatorKeepsMoving";
export type SlidingIndicatorPhase = "start" | "collapse" | "settle" | "retarget";

/** One sampled animation frame of the sliding indicator. */
export interface IndicatorFrameSample {
  frame: number;
  atMs: number;
  /** Indicator bounding box on this frame, or null if unmounted/disconnected. */
  box: Box | null;
  /** Computed opacity (`0` if hidden/unmounted). */
  opacity: number;
  /** Whether the indicator is connected and visibly rendered (`display !== "none"`, `visibility !== "hidden"`). */
  visible: boolean;
  /** Whether the indicator still had a running animation when this frame was taken; set once the input has landed. */
  running?: boolean | undefined;
  /** The box seen on the first frame past the observation limit with no box motion left; the settle verdict judges this one. */
  cutoffBox?: Box | null | undefined;
  /** How far the box moved from `cutoffBox` on later frames: movement with no animation evidence behind it. */
  lateMovePx?: number | undefined;
}

/** Complete transition observation of a sliding indicator moving from `fromItemBox` to `toItemBox`. */
export interface SlidingIndicatorObservation {
  /** Structural identifier for reports (never page text). */
  id: string;
  /** Source item bounding box (selected before the switch), or null if absent. */
  fromItemBox: Box | null;
  /** Target item bounding box (selected after the switch), or null if absent. */
  toItemBox: Box | null;
  /** Indicator bounding box at rest on the source item BEFORE triggering the switch. */
  baselineIndicatorBox: Box | null;
  /** Ordered frames captured right after triggering the switch through settle. */
  frames: readonly IndicatorFrameSample[];
  /** Whether `prefers-reduced-motion: reduce` was active during the transition. Defaults to `false`. */
  reducedMotion?: boolean | undefined;
  /** Optional explicit expected final indicator box; inferred from baseline insets on `fromItemBox` -> `toItemBox` when omitted. */
  expectedEndBox?: Box | undefined;
  /** Index of the first sampled frame after the click that retargeted an in-flight slide. */
  retargetFrameIndex?: number | undefined;
  /** Index of the first sampled frame after that click's press, when a frame fell between the two. */
  retargetPressFrameIndex?: number | undefined;
}

/** Tuning thresholds for {@link judgeSlidingIndicator}. */
export interface SlidingIndicatorOptions {
  /** Minimum travel distance in CSS px between source and target to judge a slide. Defaults to `8`. */
  minTravelPx?: number | undefined;
  /** Maximum tolerated initial distance from baseline start position as a fraction of travel before flagging wrong-origin/jump. Defaults to `0.55`. */
  maxStartJumpShare?: number | undefined;
  /** Maximum tolerated backward displacement away from target on early frames in CSS px. Defaults to `4`. */
  maxBacktrackPx?: number | undefined;
  /** Minimum preserved fraction of `min(startDim, endDim)` for both width and height across every frame. Defaults to `0.5`. */
  minSizeRatio?: number | undefined;
  /** Minimum opacity across every frame to avoid visibility-drop collapse. Defaults to `0.1`. */
  minOpacity?: number | undefined;
  /** Maximum tolerated CSS px error between settled indicator box and expected target box. Defaults to `2.0`. */
  maxSettleErrorPx?: number | undefined;
  /** Maximum tolerated overshoot past the target along the slide axis as a share of travel. Defaults to `0.25`. */
  maxOvershootShare?: number | undefined;
  /** Minimum share of the indicator's speed before the press that continues on every frame just after the click. Defaults to `0.5`. */
  minRetargetVelocityShare?: number | undefined;
}

/** One detected start, collapse, or settle defect on a sliding indicator. */
export interface SlidingIndicatorFinding {
  measure: SlidingIndicatorMeasure;
  target: string;
  /** Transition phase where the defect occurred (`"start"`, `"collapse"`, or `"settle"`). */
  phase: SlidingIndicatorPhase;
  kind:
    | "wrong-origin"
    | "teleport"
    | "width-collapse"
    | "height-collapse"
    | "visibility-drop"
    | "misaligned"
    | "unsettled"
    | "overshoot"
    | "velocity-drop";
  measurements: Record<string, number>;
}

/** Diagnostic record when a sliding indicator transition could not be judged. */
export interface SlidingIndicatorSkipped {
  target: string;
  reason: string;
}

/** Full result returned by {@link judgeSlidingIndicator}. */
export interface SlidingIndicatorResult {
  /** Per-measure finding counts; omitted when no valid transition was measured (never silently `0`). */
  measures: Partial<Record<SlidingIndicatorMeasure, number>>;
  unmeasured: Partial<Record<SlidingIndicatorMeasure, string>>;
  findings: SlidingIndicatorFinding[];
  measuredTransitions: number;
  skipped: SlidingIndicatorSkipped[];
}

type ResolvedOptions = { [K in keyof SlidingIndicatorOptions]-?: NonNullable<SlidingIndicatorOptions[K]> };

/** How long after the click a stop is looked for, and the longest gap between frames that can still show one. */
const retargetWindowMs = 34;

const DEFAULTS: ResolvedOptions = {
  minTravelPx: 8,
  maxStartJumpShare: 0.55,
  maxBacktrackPx: 4,
  minSizeRatio: 0.5,
  minOpacity: 0.1,
  maxSettleErrorPx: 2.0,
  maxOvershootShare: 0.25,
  minRetargetVelocityShare: 0.5,
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const centerOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

// Predicts the expected settled indicator box on `toItem` by preserving the baseline indicator's insets from `fromItem`
// along the active axes (handles full-bleed thumbs, inset pills, bottom underlines, and vertical side bars alike).
function inferExpectedEndBox(fromItem: Box, toItem: Box, baseline: Box): Box {
  const dxCenter = Math.abs(centerOf(toItem).x - centerOf(fromItem).x);
  const dyCenter = Math.abs(centerOf(toItem).y - centerOf(fromItem).y);
  const horizontal = dxCenter >= dyCenter;

  const insetLeft = baseline.x - fromItem.x;
  const insetRight = fromItem.x + fromItem.width - (baseline.x + baseline.width);
  const insetTop = baseline.y - fromItem.y;
  const insetBottom = fromItem.y + fromItem.height - (baseline.y + baseline.height);

  if (horizontal) {
    const width = Math.max(1, toItem.width - insetLeft - insetRight);
    return { x: toItem.x + insetLeft, y: toItem.y + insetTop, width, height: baseline.height };
  }
  const height = Math.max(1, toItem.height - insetTop - insetBottom);
  return { x: toItem.x + insetLeft, y: toItem.y + insetTop, width: baseline.width, height };
}

/**
 * Judges sliding active-indicator transitions (tabs underlines, segmented-control thumbs, nav pills) under
 * `slidingIndicatorJumps` and, for a slide sent on to another item, `slidingIndicatorKeepsMoving`, with `phase` and `kind`
 * in every finding:
 * - `start`: starts from the wrong origin (e.g. `(0, 0)` or backtracking away from target) or teleports with zero
 *   intermediate frames under normal motion (`prefers-reduced-motion: reduce` permits immediate landing).
 * - `collapse`: width collapse, height collapse, or visibility/opacity drop on any sampled frame.
 * - `settle`: fails to settle cleanly on the predicted target box, remains unsettled at window end, or overshoots.
 * - `retarget`: loses its speed when sent on, the same way, mid-slide. A slide sent back must slow, so it is unmeasured.
 *
 * Missing-data and positive-visibility controls omit unmeasured transitions from `measures` rather than reporting `0`.
 */
export function judgeSlidingIndicator(
  observations: readonly SlidingIndicatorObservation[],
  userOptions: SlidingIndicatorOptions = {},
): SlidingIndicatorResult {
  const options: ResolvedOptions = {
    minTravelPx: userOptions.minTravelPx ?? DEFAULTS.minTravelPx,
    maxStartJumpShare: userOptions.maxStartJumpShare ?? DEFAULTS.maxStartJumpShare,
    maxBacktrackPx: userOptions.maxBacktrackPx ?? DEFAULTS.maxBacktrackPx,
    minSizeRatio: userOptions.minSizeRatio ?? DEFAULTS.minSizeRatio,
    minOpacity: userOptions.minOpacity ?? DEFAULTS.minOpacity,
    maxSettleErrorPx: userOptions.maxSettleErrorPx ?? DEFAULTS.maxSettleErrorPx,
    maxOvershootShare: userOptions.maxOvershootShare ?? DEFAULTS.maxOvershootShare,
    minRetargetVelocityShare: userOptions.minRetargetVelocityShare ?? DEFAULTS.minRetargetVelocityShare,
  };

  const findings: SlidingIndicatorFinding[] = [];
  const skipped: SlidingIndicatorSkipped[] = [];
  let measuredTransitions = 0;
  let measuredRetargets = 0;
  let unmeasuredRetarget: string | undefined;

  if (!observations || observations.length === 0) {
    const reason = "no sliding-indicator observations provided";
    return {
      measures: {},
      unmeasured: { slidingIndicatorJumps: reason },
      findings,
      measuredTransitions,
      skipped,
    };
  }

  for (const obs of observations) {
    if (!obs.fromItemBox || obs.fromItemBox.width <= 0 || obs.fromItemBox.height <= 0) {
      skipped.push({ target: obs.id, reason: "source item is missing or not visible" });
      continue;
    }
    if (!obs.toItemBox || obs.toItemBox.width <= 0 || obs.toItemBox.height <= 0) {
      skipped.push({ target: obs.id, reason: "target item is missing or not visible" });
      continue;
    }
    if (!obs.baselineIndicatorBox || obs.baselineIndicatorBox.width <= 0 || obs.baselineIndicatorBox.height <= 0) {
      skipped.push({ target: obs.id, reason: "baseline indicator is missing or not visible on source item" });
      continue;
    }
    if (obs.frames.length < 2) {
      skipped.push({ target: obs.id, reason: "insufficient transition frames sampled (< 2)" });
      continue;
    }

    if (obs.retargetFrameIndex !== undefined) {
      const index = obs.retargetFrameIndex;
      const pressIndex = obs.retargetPressFrameIndex ?? index;
      const before = obs.frames[pressIndex - 1];
      const prior = obs.frames[pressIndex - 2];
      const lastBeforeClick = obs.frames[index - 1];
      // A CSS transition shows its new curve a frame after the click, so one frame is not enough to see a stop.
      const judged = lastBeforeClick
        ? [
            lastBeforeClick,
            ...obs.frames.slice(index).filter((_, i, rest) =>
              i === 0 || rest[i - 1]!.atMs - lastBeforeClick.atMs < retargetWindowMs),
          ]
        : [];
      const boxes = [prior, before, ...judged].map((sample) => sample?.box);
      if (judged.length < 2 || boxes.some((box) => !box) || prior!.atMs >= before!.atMs ||
        judged.some((sample, i) => i > 0 && judged[i - 1]!.atMs >= sample.atMs)) {
        unmeasuredRetarget ??= "retarget needs two frames before and one after it";
      } else if (lastBeforeClick!.atMs - before!.atMs > retargetWindowMs ||
        judged.some((sample, i) => i > 0 && sample.atMs - judged[i - 1]!.atMs > retargetWindowMs)) {
        unmeasuredRetarget ??= "frames around the retarget were too far apart to see a stop";
      } else {
        const horizontal = Math.abs(centerOf(obs.toItemBox).x - centerOf(obs.fromItemBox).x) >=
          Math.abs(centerOf(obs.toItemBox).y - centerOf(obs.fromItemBox).y);
        const axis = horizontal ? "x" : "y";
        const speed = (from: IndicatorFrameSample, to: IndicatorFrameSample) =>
          (to.box![axis] - from.box![axis]) / (to.atMs - from.atMs);
        const previousSpeed = speed(prior!, before!);
        if (Math.abs(previousSpeed) < 0.05) {
          unmeasuredRetarget ??= "indicator had no measurable speed immediately before the retarget";
        } else if ((centerOf(obs.toItemBox)[axis] - centerOf(before!.box!)[axis]) * previousSpeed <= 0) {
          unmeasuredRetarget ??= "the retarget sent the indicator back, so it had to slow";
        } else {
          measuredRetargets++;
          const shares = judged.slice(1).map((sample, i) => speed(judged[i]!, sample) / previousSpeed);
          const preservedShare = Math.min(...shares);
          const continuedSpeed = preservedShare * previousSpeed;
          if (preservedShare < options.minRetargetVelocityShare) {
            findings.push({
              measure: "slidingIndicatorKeepsMoving",
              target: obs.id,
              phase: "retarget",
              kind: "velocity-drop",
              measurements: {
                previousSpeedPxMs: round2(previousSpeed),
                continuedSpeedPxMs: round2(continuedSpeed),
                preservedShare: round2(preservedShare),
                minPreservedShare: options.minRetargetVelocityShare,
                frame: index + shares.indexOf(preservedShare),
              },
            });
          }
        }
      }
    }

    const startBox = obs.baselineIndicatorBox;
    const expectedEnd = obs.expectedEndBox ?? inferExpectedEndBox(obs.fromItemBox, obs.toItemBox, startBox);
    const startCenter = centerOf(startBox);
    const endCenter = centerOf(expectedEnd);
    const vx = endCenter.x - startCenter.x;
    const vy = endCenter.y - startCenter.y;
    const travelPx = Math.hypot(vx, vy);

    if (travelPx < options.minTravelPx) {
      skipped.push({
        target: obs.id,
        reason: `travel distance ${round2(travelPx)}px is below minimum ${options.minTravelPx}px`,
      });
      continue;
    }

    measuredTransitions++;
    const ux = vx / travelPx;
    const uy = vy / travelPx;
    const projectAlong = (box: Box) => {
      const c = centerOf(box);
      return (c.x - startCenter.x) * ux + (c.y - startCenter.y) * uy;
    };
    const projectPerp = (box: Box) => {
      const c = centerOf(box);
      return Math.abs(-(c.x - startCenter.x) * uy + (c.y - startCenter.y) * ux);
    };

    const reduced = obs.reducedMotion === true;

    // 1. Mid-flight non-collapse check (applies in BOTH normal and reduced motion).
    const minExpectedWidth = Math.max(2, Math.min(startBox.width, expectedEnd.width) * options.minSizeRatio);
    const minExpectedHeight = Math.max(1, Math.min(startBox.height, expectedEnd.height) * options.minSizeRatio);
    let reportedCollapse = false;

    for (const sample of obs.frames) {
      if (!sample.visible || !sample.box || sample.opacity < options.minOpacity) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "collapse",
          kind: "visibility-drop",
          measurements: { frame: sample.frame, atMs: round2(sample.atMs), opacity: round2(sample.opacity) },
        });
        reportedCollapse = true;
        break;
      }
      if (sample.box.width < minExpectedWidth) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "collapse",
          kind: "width-collapse",
          measurements: {
            frame: sample.frame,
            atMs: round2(sample.atMs),
            widthPx: round2(sample.box.width),
            minExpectedWidthPx: round2(minExpectedWidth),
          },
        });
        reportedCollapse = true;
        break;
      }
      if (sample.box.height < minExpectedHeight) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "collapse",
          kind: "height-collapse",
          measurements: {
            frame: sample.frame,
            atMs: round2(sample.atMs),
            heightPx: round2(sample.box.height),
            minExpectedHeightPx: round2(minExpectedHeight),
          },
        });
        reportedCollapse = true;
        break;
      }
    }

    const visibleFrames = obs.frames.filter(
      (sample): sample is IndicatorFrameSample & { box: Box } =>
        sample.visible && sample.box !== null && sample.opacity >= options.minOpacity,
    );
    if (visibleFrames.length === 0) {
      if (!reportedCollapse) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "collapse",
          kind: "visibility-drop",
          measurements: { frame: 0, atMs: 0, opacity: 0 },
        });
      }
      continue;
    }

    // 2. Start check: starts near source item A without backtracking to (0,0) or teleporting under normal motion.
    const projections = visibleFrames.map((sample) => ({
      sample,
      along: projectAlong(sample.box),
      perp: projectPerp(sample.box),
    }));

    const minAlong = Math.min(...projections.map((p) => p.along));
    const maxPerp = Math.max(...projections.map((p) => p.perp));
    const firstMoved = projections.find((p) => Math.abs(p.along) > 1 || p.perp > 1);

    if (minAlong < -options.maxBacktrackPx || maxPerp > Math.max(options.maxBacktrackPx * 2, Math.min(startBox.height, startBox.width))) {
      const worst = projections.reduce((a, b) => (b.along < a.along ? b : a));
      findings.push({
        measure: "slidingIndicatorJumps",
        target: obs.id,
        phase: "start",
        kind: "wrong-origin",
        measurements: {
          minAlongPx: round2(minAlong),
          maxPerpPx: round2(maxPerp),
          travelPx: round2(travelPx),
          frame: worst.sample.frame,
          atMs: round2(worst.sample.atMs),
        },
      });
    } else if (!reduced) {
      const intermediateFrames = projections.filter(
        (p) => p.along > Math.max(1.5, travelPx * 0.03) && p.along < travelPx - Math.max(1.5, travelPx * 0.03),
      );
      const firstShare = firstMoved ? firstMoved.along / travelPx : 0;
      if (intermediateFrames.length === 0 && projections.some((p) => Math.abs(p.along - travelPx) <= options.maxSettleErrorPx + 2)) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "start",
          kind: "teleport",
          measurements: {
            travelPx: round2(travelPx),
            firstMoveShare: round2(firstShare),
            sampledFrames: visibleFrames.length,
          },
        });
      } else if (firstMoved && firstShare > options.maxStartJumpShare && intermediateFrames.length < 2) {
        findings.push({
          measure: "slidingIndicatorJumps",
          target: obs.id,
          phase: "start",
          kind: "wrong-origin",
          measurements: {
            travelPx: round2(travelPx),
            firstMovePx: round2(firstMoved.along),
            firstMoveShare: round2(firstShare),
            frame: firstMoved.sample.frame,
          },
        });
      }
    }

    // 3. Settle check: lands cleanly on expected target box, stops moving, and does not excessively overshoot.
    const last = visibleFrames[visibleFrames.length - 1]!;
    const prev = visibleFrames.length >= 2 ? visibleFrames[visibleFrames.length - 2]! : last;
    const tailMove = Math.max(
      Math.abs(last.box.x - prev.box.x),
      Math.abs(last.box.y - prev.box.y),
      Math.abs(last.box.width - prev.box.width),
      Math.abs(last.box.height - prev.box.height),
    );
    const settledBox = last.cutoffBox ?? last.box;
    const maxAlong = Math.max(...projections.map((p) => p.along));
    const overshootPx = maxAlong - travelPx;
    const maxOvershootPx = Math.max(6, travelPx * options.maxOvershootShare);

    const settleErrX = Math.abs(settledBox.x - expectedEnd.x);
    const settleErrY = Math.abs(settledBox.y - expectedEnd.y);
    const settleErrW = Math.abs(settledBox.width - expectedEnd.width);
    const settleErrH = Math.abs(settledBox.height - expectedEnd.height);
    const maxSettleErr = Math.max(settleErrX, settleErrY, settleErrW, settleErrH);

    // A frame that arrives late or twice can repeat the previous box, so the last two frames alone cannot say the motion ended.
    const stillRunning = last.running === true;
    const lateMove = last.lateMovePx ?? 0;
    if (tailMove > 0.5 || stillRunning || lateMove > 0.25) {
      findings.push({
        measure: "slidingIndicatorJumps",
        target: obs.id,
        phase: "settle",
        kind: "unsettled",
        measurements: {
          tailMovePx: round2(Math.max(tailMove, lateMove)),
          animationRunningAtEnd: stillRunning ? 1 : 0,
          maxSettleErrorPx: round2(maxSettleErr),
          lastFrame: last.frame,
          lastAtMs: round2(last.atMs),
        },
      });
    } else if (maxSettleErr > options.maxSettleErrorPx) {
      findings.push({
        measure: "slidingIndicatorJumps",
        target: obs.id,
        phase: "settle",
        kind: "misaligned",
        measurements: {
          errXPx: round2(settleErrX),
          errYPx: round2(settleErrY),
          errWidthPx: round2(settleErrW),
          errHeightPx: round2(settleErrH),
          maxSettleErrorPx: round2(maxSettleErr),
          expectedX: round2(expectedEnd.x),
          actualX: round2(settledBox.x),
          expectedWidth: round2(expectedEnd.width),
          actualWidth: round2(settledBox.width),
        },
      });
    } else if (overshootPx > maxOvershootPx) {
      findings.push({
        measure: "slidingIndicatorJumps",
        target: obs.id,
        phase: "settle",
        kind: "overshoot",
        measurements: {
          overshootPx: round2(overshootPx),
          maxAllowedOvershootPx: round2(maxOvershootPx),
          travelPx: round2(travelPx),
        },
      });
    }
  }

  if (measuredTransitions === 0) {
    const reason = skipped[0]?.reason ?? "no valid sliding-indicator transitions measured";
    return {
      measures: measuredRetargets > 0
        ? {
            slidingIndicatorKeepsMoving: findings.filter((finding) => finding.measure === "slidingIndicatorKeepsMoving").length,
          }
        : {},
      unmeasured: {
        slidingIndicatorJumps: reason,
        ...(unmeasuredRetarget ? { slidingIndicatorKeepsMoving: unmeasuredRetarget } : {}),
      },
      findings,
      measuredTransitions,
      skipped,
    };
  }

  return {
    measures: {
      slidingIndicatorJumps: findings.filter((finding) => finding.measure === "slidingIndicatorJumps").length,
      ...(measuredRetargets > 0 ? {
        slidingIndicatorKeepsMoving: findings.filter((finding) => finding.measure === "slidingIndicatorKeepsMoving").length,
      } : {}),
    },
    unmeasured: unmeasuredRetarget ? { slidingIndicatorKeepsMoving: unmeasuredRetarget } : {},
    findings,
    measuredTransitions,
    skipped,
  };
}

/** Minimal structural Playwright-like page interface for live browser probing without extra dependencies. */
export interface SlidingIndicatorPage {
  click(selector: string): Promise<void>;
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
}

/** Selector specification for probing a sliding indicator transition on a live browser page. */
export interface SlidingIndicatorProbeSpec {
  id: string;
  /** Selector for the initially selected item. */
  fromItemSelector: string;
  /** Selector for the target item to click/activate. */
  toItemSelector: string;
  /** Selector for the sliding indicator / thumb / underline element. */
  indicatorSelector: string;
  /** Optional second tab to select once the first slide is visibly underway. */
  retargetWithSelector?: string | undefined;
  /** Maximum milliseconds to sample frames until settled. Defaults to `700`. */
  maxSampleMs?: number | undefined;
}

/**
 * Captures baseline geometry, clicks `toItemSelector`, and samples every animation frame of the sliding indicator
 * until settled (or `maxSampleMs`), returning an observation ready for {@link judgeSlidingIndicator}. When
 * `retargetWithSelector` is set, it selects that tab once the first slide has visibly started. Give it a tab farther on
 * than the first: a slide sent on to a nearer one has to slow, which would read as lost speed.
 */
export async function probeSlidingIndicatorOnPage(
  page: SlidingIndicatorPage,
  spec: SlidingIndicatorProbeSpec,
): Promise<SlidingIndicatorObservation> {
  const maxSampleMs = spec.maxSampleMs ?? 700;
  const retargetSel = spec.retargetWithSelector ?? null;
  const recorderKey = `__ouroSlidingRecorder${Math.random().toString(36).slice(2)}`;

  const baseline = await page.evaluate(
    ({ fromSel, toSel, indSel }) => {
      const boxOf = (sel: string) => {
        const el = globalThis.document.querySelector(sel);
        if (!el) return null;
        const s = globalThis.getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) <= 0) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      };
      const reducedMotion =
        typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
      return {
        fromItemBox: boxOf(fromSel),
        toItemBox: boxOf(toSel),
        baselineIndicatorBox: boxOf(indSel),
        reducedMotion,
      };
    },
    {
      fromSel: spec.fromItemSelector,
      toSel: spec.retargetWithSelector ?? spec.toItemSelector,
      indSel: spec.indicatorSelector,
    },
  );

  if (!baseline.fromItemBox || !baseline.toItemBox || !baseline.baselineIndicatorBox) {
    return {
      id: spec.id,
      fromItemBox: baseline.fromItemBox,
      toItemBox: baseline.toItemBox,
      baselineIndicatorBox: baseline.baselineIndicatorBox,
      frames: [],
      reducedMotion: baseline.reducedMotion,
    };
  }

  // Start the rAF recorder BEFORE clicking so frame 1 after the click is never missed on fast transitions.
  const samplingPromise = page.evaluate(
    ({ indSel, toSel, retargetSel, fromBox, toBox, maxMs, key }) =>
      new Promise<{ frames: IndicatorFrameSample[]; retargetFrameIndex?: number; retargetPressFrameIndex?: number }>((resolve) => {
        const frames: IndicatorFrameSample[] = [];
        const start = globalThis.performance.now();
        let frame = 0;
        let movedOnce = false;
        let stillCount = 0;
        let pastLimit = 0;
        let cutoffBox: { x: number; y: number; width: number; height: number } | null = null;
        // Frames sampled after the limit, so the last two judge the tail.
        const confirmingFrames = 3;
        let prevBox: Box | null = null;
        // The window is counted from the input, not from when recording began: a slow click must not eat it.
        let inputAt: number | null = null;
        let retargetPressAt: number | null = null;
        let retargetPressFrameIndex: number | undefined;
        let retargetAt: number | null = null;
        let retargetFrameIndex: number | undefined;
        let signalRetarget!: () => void;
        const retargetReady = new Promise<void>((done) => {
          signalRetarget = done;
        });
        // Only the target's own input starts the window, and motion seen before it is not the slide's.
        const onInput = (event: Event) => {
          const target = event.target;
          if (!(target instanceof globalThis.Element)) return;
          if (inputAt === null && target.closest(toSel)) {
            inputAt = globalThis.performance.now() - start;
            movedOnce = false;
            stillCount = 0;
            prevBox = null;
          } else if (retargetSel && inputAt !== null && retargetAt === null && target.closest(retargetSel)) {
            // A press alone selects nothing in most tabs, so the click is the retarget.
            if (event.type === "click") retargetAt = globalThis.performance.now() - start;
            else retargetPressAt = globalThis.performance.now() - start;
          }
        };
        globalThis.document.addEventListener("pointerdown", onInput, true);
        globalThis.document.addEventListener("click", onInput, true);
        let done = false;
        const finish = () => {
          done = true;
          // Whoever waits to retarget must not wait for a slide that has ended.
          signalRetarget();
          globalThis.document.removeEventListener("pointerdown", onInput, true);
          globalThis.document.removeEventListener("click", onInput, true);
          delete (globalThis as Record<string, unknown>)[key];
          resolve({
            frames,
            ...(retargetSel ? { retargetFrameIndex: retargetFrameIndex ?? -1 } : {}),
            ...(retargetPressFrameIndex === undefined ? {} : { retargetPressFrameIndex }),
          });
        };
        (globalThis as Record<string, unknown>)[key] = {
          sawInput: () => inputAt !== null,
          waitForRetarget: () => retargetReady,
          abort: () => {
            frames.length = 0;
            finish();
          },
        };
        const step = (frameTime: number) => {
          if (done) return;
          // The frame's own time, which motion is drawn for, however late this callback runs.
          const now = frameTime - start;
          const el = globalThis.document.querySelector(indSel);
          let box: Box | null = null;
          let opacity = 0;
          let visible = false;
          if (el && el.isConnected) {
            let op = 1;
            let hidden = false;
            for (let node: Element | null = el; node; node = node.parentElement) {
              const s = globalThis.getComputedStyle(node);
              if (s.display === "none" || s.visibility === "hidden") {
                hidden = true;
                break;
              }
              op *= Number(s.opacity);
            }
            const r = el.getBoundingClientRect();
            opacity = hidden ? 0 : op;
            visible = !hidden && opacity > 0;
            box = { x: r.x, y: r.y, width: r.width, height: r.height };
          }
          const frameSample: IndicatorFrameSample = { frame: frame++, atMs: now, box, opacity, visible };
          if (retargetPressAt !== null && retargetPressFrameIndex === undefined) retargetPressFrameIndex = frames.length;
          if (retargetAt !== null && retargetFrameIndex === undefined) retargetFrameIndex = frames.length;
          if (inputAt === null && frames.length > 1) frames.pop();
          frames.push(frameSample);
          if (inputAt === null) {
            prevBox = box;
            globalThis.requestAnimationFrame(step);
            return;
          }
          if (retargetSel && retargetAt === null && box && fromBox && toBox) {
            const startCenterX = fromBox.x + fromBox.width / 2;
            const startCenterY = fromBox.y + fromBox.height / 2;
            const targetCenterX = toBox.x + toBox.width / 2;
            const targetCenterY = toBox.y + toBox.height / 2;
            const horizontal = Math.abs(targetCenterX - startCenterX) >= Math.abs(targetCenterY - startCenterY);
            const travel = horizontal ? targetCenterX - startCenterX : targetCenterY - startCenterY;
            const position = horizontal ? box.x + box.width / 2 - startCenterX : box.y + box.height / 2 - startCenterY;
            if (Math.sign(travel) * position >= Math.min(12, Math.abs(travel) * 0.25)) signalRetarget();
            if (now - inputAt >= maxMs) signalRetarget();
          }
          if (prevBox && box) {
            const delta = Math.max(
              Math.abs(box.x - prevBox.x),
              Math.abs(box.y - prevBox.y),
              Math.abs(box.width - prevBox.width),
              Math.abs(box.height - prevBox.height),
            );
            if (delta > 0.25) {
              movedOnce = true;
              stillCount = 0;
            } else if (movedOnce) {
              stillCount++;
            }
          }
          prevBox = box;
          const running =
            el && typeof el.getAnimations === "function"
              ? el.getAnimations().some((anim) => anim.playState === "running")
              : false;
          // Only motion that can move or resize the box counts as the slide still running; a colour or opacity animation may outlast it.
          const boxMotionRunning =
            el && typeof el.getAnimations === "function"
              ? el.getAnimations().some((anim) => {
                  if (anim.playState !== "running") return false;
                  const names: string[] = [];
                  const transitionProperty = (anim as { transitionProperty?: unknown }).transitionProperty;
                  if (typeof transitionProperty === "string") names.push(transitionProperty);
                  const effect = anim.effect as { getKeyframes?: () => object[] } | null;
                  const keyframes = effect && typeof effect.getKeyframes === "function" ? effect.getKeyframes() : [];
                  for (const keyframe of keyframes) for (const key of Object.keys(keyframe)) names.push(key);
                  return names.some((name) =>
                    /^(transform|translate|scale|rotate|offset[-A-Z].*|inset.*|left|right|top|bottom|width|height|min-?width|max-?width|margin.*|padding.*|border.*width|borderWidth.*)$/i.test(name),
                  );
                })
              : false;
          frameSample.running = boxMotionRunning;
          // Motion still running at the limit is the verdict as it stands; only an arrival with no motion left to see is ambiguous.
          if (now - inputAt >= maxMs) {
            if (boxMotionRunning) {
              finish();
              return;
            }
            pastLimit += 1;
            if (pastLimit === 1) cutoffBox = box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
            // Moving again after the deadline is the slide still going, however near the target it is.
            if (pastLimit > 1 && cutoffBox && box) {
              const moved = Math.max(
                Math.abs(box.x - cutoffBox.x),
                Math.abs(box.y - cutoffBox.y),
                Math.abs(box.width - cutoffBox.width),
                Math.abs(box.height - cutoffBox.height),
              );
              frameSample.cutoffBox = cutoffBox;
              if (moved > 0.25) {
                frameSample.lateMovePx = moved;
                finish();
                return;
              }
            }
            if (cutoffBox) frameSample.cutoffBox = cutoffBox;
          }
          // A frame that arrives only after the limit (a stalled thread) shows where the slide ended, not that it stopped: take a
          // few more frames, so the last two can tell the motion ending from the observation ending.
          if ((movedOnce && !running && stillCount >= 3 && now - inputAt >= 80) || pastLimit > confirmingFrames) {
            finish();
            return;
          }
          globalThis.requestAnimationFrame(step);
        };
        globalThis.requestAnimationFrame(step);
      }),
    {
      indSel: spec.indicatorSelector,
      toSel: spec.toItemSelector,
      retargetSel,
      fromBox: baseline.baselineIndicatorBox,
      toBox: baseline.toItemBox,
      maxMs: maxSampleMs,
      key: recorderKey,
    },
  );

  samplingPromise.catch(() => undefined);
  const stopRecorder = (): Promise<unknown> =>
    page
      .evaluate((key) => (globalThis as unknown as Record<string, { abort(): void } | undefined>)[key]?.abort(), recorderKey)
      .catch(() => undefined);
  try {
    await page.click(spec.toItemSelector);
    if (retargetSel) {
      await page.evaluate((key) =>
        (globalThis as unknown as Record<string, { waitForRetarget(): Promise<void> } | undefined>)[key]?.waitForRetarget(),
        recorderKey,
      );
      await page.click(retargetSel);
    }
  } catch (error) {
    await stopRecorder();
    throw error;
  }
  const sawInput = await page
    .evaluate((key) => (globalThis as unknown as Record<string, { sawInput(): boolean } | undefined>)[key]?.sawInput() ?? true, recorderKey)
    .catch(() => false);
  if (!sawInput) await stopRecorder();
  const result: { frames: IndicatorFrameSample[]; retargetFrameIndex?: number; retargetPressFrameIndex?: number } = sawInput
    ? await samplingPromise
    : await samplingPromise.then(() => ({ frames: [] }));

  return {
    id: spec.id,
    fromItemBox: baseline.fromItemBox,
    toItemBox: baseline.toItemBox,
    baselineIndicatorBox: baseline.baselineIndicatorBox,
    frames: result.frames,
    reducedMotion: baseline.reducedMotion,
    ...(result.retargetFrameIndex === undefined ? {} : { retargetFrameIndex: result.retargetFrameIndex }),
    ...(result.retargetPressFrameIndex === undefined ? {} : { retargetPressFrameIndex: result.retargetPressFrameIndex }),
  };
}
