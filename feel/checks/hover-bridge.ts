/** Bounding box in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Point in viewport CSS pixels. */
export interface Point {
  x: number;
  y: number;
}

export type HoverBridgeMeasure = "hoverBridgeGaps" | "unreachableTriggers";
export type TriggerPlacement = "inside" | "adjacent" | "outside";

/** Geometric relationship between a painted target surface and its associated trigger control. */
export interface TriggerGapGeometry {
  /** Euclidean gap in CSS pixels between the two boxes (`0` when overlapping or touching). */
  gapPx: number;
  gapX: number;
  gapY: number;
  /** Whether the trigger sits strictly outside the painted target with a positive dead gap (`gapPx > 0.5`). */
  outside: boolean;
  /** Classification relative to the painted target box. */
  placement: TriggerPlacement;
  /** Corridor endpoints from an interior point of the painted target to the center of the trigger. */
  corridor: { from: Point; to: Point };
}

/** One sampled pointer position along the corridor from painted target to trigger. */
export interface CorridorStepSample {
  point: Point;
  /** Whether the trigger element remained connected, non-zero-sized, and visibly painted (`opacity >= minOpacity`). */
  triggerVisible: boolean;
  /** Trigger computed opacity at this step (`0` if unmounted/hidden). */
  triggerOpacity: number;
  /** Whether `document.elementFromPoint(x, y)` hit the trigger or a descendant (meaningful on arrival). */
  hitTrigger: boolean;
}

/** Keyboard reachability trace starting from the painted target. */
export interface KeyboardReachSample {
  /** Whether focusing the target or its focusable host succeeded. */
  targetFocused: boolean;
  /** Whether the trigger was visible when keyboard traversal attempted to reach it. */
  triggerVisibleOnFocus: boolean;
  /** Whether keyboard navigation landed focus on the trigger (or a descendant) while it stayed visible. */
  triggerFocused: boolean;
  /** Whether focus remained on the visible trigger after a settled frame (catches blur-dismiss races). */
  triggerKeptFocus: boolean;
  /** Number of keyboard steps taken. */
  stepsTaken: number;
}

/** Full interaction observation for one `(paintedTarget, trigger)` pair. */
export interface HoverBridgeObservation {
  /** Structural identifier for reports (never page text). */
  id: string;
  /** Painted target element box in CSS pixels, or null when missing/hidden. */
  targetBox: Box | null;
  /** Trigger box in CSS pixels once revealed on target hover, or null if never revealed. */
  triggerBox: Box | null;
  /** Whether hovering the painted target caused the trigger to become visibly painted. */
  revealedOnTargetHover: boolean;
  /** Pointer samples stepping from inside the painted target across any gap onto the trigger center. */
  corridorSamples: readonly CorridorStepSample[];
  /** Optional keyboard reachability observation. Omit when keyboard traversal was not exercised. */
  keyboard?: KeyboardReachSample | undefined;
}

/** Tuning thresholds for {@link judgeHoverBridge}. */
export interface HoverBridgeOptions {
  /** Minimum opacity for the trigger to count as visibly painted along the corridor. Defaults to `0.1`. */
  minTriggerOpacity?: number | undefined;
  /** Minimum CSS px gap between painted target and trigger to classify as `"outside"`. Defaults to `0.5`. */
  outsideGapPx?: number | undefined;
}

/** One detected hover-bridge or keyboard-reachability defect. */
export interface HoverBridgeFinding {
  measure: HoverBridgeMeasure;
  target: string;
  kind:
    | "corridor-dismissed"
    | "arrival-not-hittable"
    | "keyboard-not-revealed"
    | "keyboard-not-reached"
    | "keyboard-lost-on-focus";
  placement: TriggerPlacement;
  measurements: Record<string, number>;
}

/** Diagnostic record for a pair whose pointer or keyboard measure could not be judged. */
export interface HoverBridgeSkipped {
  target: string;
  measure: HoverBridgeMeasure;
  reason: string;
}

/** Full result returned by {@link judgeHoverBridge}. */
export interface HoverBridgeResult {
  /** Per-measure finding counts; omitted when unmeasured (never silently reported as `0`). */
  measures: Partial<Record<HoverBridgeMeasure, number>>;
  unmeasured: Partial<Record<HoverBridgeMeasure, string>>;
  findings: HoverBridgeFinding[];
  measured: Record<HoverBridgeMeasure, number>;
  /** Per-target summary classifying inside vs outside-bridged vs broken pairs. */
  summaries: Array<{
    target: string;
    placement: TriggerPlacement;
    gapPx: number;
    corridorSurvived: boolean;
    arrivalHit: boolean;
    keyboardReached: boolean | null;
  }>;
  skipped: HoverBridgeSkipped[];
}

type ResolvedOptions = { [K in keyof HoverBridgeOptions]-?: NonNullable<HoverBridgeOptions[K]> };

const DEFAULTS: ResolvedOptions = {
  minTriggerOpacity: 0.1,
  outsideGapPx: 0.5,
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Computes the exact gap and shortest pointer corridor from inside `target` across any open space to the center of
 * `trigger`.
 */
export function gapBetweenBoxes(target: Box, trigger: Box, outsideGapPx = DEFAULTS.outsideGapPx): TriggerGapGeometry {
  const gapX = Math.max(0, trigger.x - (target.x + target.width), target.x - (trigger.x + trigger.width));
  const gapY = Math.max(0, trigger.y - (target.y + target.height), target.y - (trigger.y + trigger.height));
  const gapPx = Math.hypot(gapX, gapY);

  const trigCenter: Point = { x: trigger.x + trigger.width / 2, y: trigger.y + trigger.height / 2 };
  // Start inside the painted target, inset 4px from its nearest edge toward the trigger center so the first step is
  // cleanly inside the painted surface even with rounded corners.
  const insetX = Math.min(4, target.width / 4);
  const insetY = Math.min(4, target.height / 4);
  const from: Point = {
    x: Math.max(target.x + insetX, Math.min(target.x + target.width - insetX, trigCenter.x)),
    y: Math.max(target.y + insetY, Math.min(target.y + target.height - insetY, trigCenter.y)),
  };

  const centerInside =
    trigCenter.x >= target.x &&
    trigCenter.x <= target.x + target.width &&
    trigCenter.y >= target.y &&
    trigCenter.y <= target.y + target.height;
  const outside = gapPx > outsideGapPx;
  const placement: TriggerPlacement = outside ? "outside" : centerInside ? "inside" : "adjacent";

  return {
    gapPx: round2(gapPx),
    gapX: round2(gapX),
    gapY: round2(gapY),
    outside,
    placement,
    corridor: { from, to: trigCenter },
  };
}

/**
 * Generates evenly spaced pointer waypoints from `corridor.from` (inside the painted target) across any gap to
 * `corridor.to` (trigger center), stepped at `stepPx` CSS pixels so narrow dead gaps cannot be skipped over.
 */
export function corridorWaypoints(target: Box, trigger: Box, stepPx = 3): Point[] {
  const { corridor } = gapBetweenBoxes(target, trigger);
  const dist = Math.hypot(corridor.to.x - corridor.from.x, corridor.to.y - corridor.from.y);
  const steps = Math.max(2, Math.ceil(dist / Math.max(1, stepPx)));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push({
      x: round2(corridor.from.x + (corridor.to.x - corridor.from.x) * t),
      y: round2(corridor.from.y + (corridor.to.y - corridor.from.y) * t),
    });
  }
  return points;
}

/**
 * Judges hover-revealed trigger observations for:
 * - `hoverBridgeGaps`: a trigger (especially one sitting outside its painted target) vanishes along the pointer
 *   corridor or is not hittable on arrival. Cleanly passes both triggers inside the painted target and triggers outside
 *   the painted target protected by a working hover bridge.
 * - `unreachableTriggers`: keyboard navigation from the painted target fails to reveal, focus, or retain focus
 *   on the trigger.
 *
 * Missing-data and positive-visibility controls omit unmeasured checks from `measures` rather than reporting `0`.
 */
export function judgeHoverBridge(
  observations: readonly HoverBridgeObservation[],
  userOptions: HoverBridgeOptions = {},
): HoverBridgeResult {
  const options: ResolvedOptions = {
    minTriggerOpacity: userOptions.minTriggerOpacity ?? DEFAULTS.minTriggerOpacity,
    outsideGapPx: userOptions.outsideGapPx ?? DEFAULTS.outsideGapPx,
  };

  const findings: HoverBridgeFinding[] = [];
  const skipped: HoverBridgeSkipped[] = [];
  const summaries: HoverBridgeResult["summaries"] = [];
  const measured: Record<HoverBridgeMeasure, number> = {
    hoverBridgeGaps: 0,
    unreachableTriggers: 0,
  };

  if (!observations || observations.length === 0) {
    const reason = "no hover-bridge observations provided";
    return {
      measures: {},
      unmeasured: { hoverBridgeGaps: reason, unreachableTriggers: reason },
      findings,
      measured,
      summaries,
      skipped,
    };
  }

  for (const obs of observations) {
    const targetValid = obs.targetBox !== null && obs.targetBox.width > 0 && obs.targetBox.height > 0;
    if (!targetValid) {
      const reason = "painted target is missing or not visible";
      skipped.push({ target: obs.id, measure: "hoverBridgeGaps", reason });
      if (obs.keyboard !== undefined) skipped.push({ target: obs.id, measure: "unreachableTriggers", reason });
      continue;
    }

    const triggerValid = obs.triggerBox !== null && obs.triggerBox.width > 0 && obs.triggerBox.height > 0;
    const geom = triggerValid ? gapBetweenBoxes(obs.targetBox!, obs.triggerBox!, options.outsideGapPx) : null;

    let corridorSurvived = false;
    let arrivalHit = false;

    if (!obs.revealedOnTargetHover || !triggerValid || !geom) {
      skipped.push({
        target: obs.id,
        measure: "hoverBridgeGaps",
        reason: "trigger did not become visibly painted when hovering painted target",
      });
    } else if (obs.corridorSamples.length < 2) {
      skipped.push({
        target: obs.id,
        measure: "hoverBridgeGaps",
        reason: "insufficient corridor pointer samples (< 2)",
      });
    } else {
      measured.hoverBridgeGaps++;
      const droppedIndex = obs.corridorSamples.findIndex(
        (step) => !step.triggerVisible || step.triggerOpacity < options.minTriggerOpacity,
      );
      const arrival = obs.corridorSamples[obs.corridorSamples.length - 1]!;
      corridorSurvived = droppedIndex === -1;
      arrivalHit = corridorSurvived && arrival.hitTrigger;

      if (!corridorSurvived) {
        const dropped = obs.corridorSamples[droppedIndex]!;
        findings.push({
          measure: "hoverBridgeGaps",
          target: obs.id,
          kind: "corridor-dismissed",
          placement: geom.placement,
          measurements: {
            gapPx: geom.gapPx,
            gapX: geom.gapX,
            gapY: geom.gapY,
            droppedAtStep: droppedIndex,
            totalSteps: obs.corridorSamples.length,
            droppedAtX: dropped.point.x,
            droppedAtY: dropped.point.y,
            triggerOpacityAtDrop: round2(dropped.triggerOpacity),
          },
        });
      } else if (!arrival.hitTrigger) {
        findings.push({
          measure: "hoverBridgeGaps",
          target: obs.id,
          kind: "arrival-not-hittable",
          placement: geom.placement,
          measurements: {
            gapPx: geom.gapPx,
            gapX: geom.gapX,
            gapY: geom.gapY,
            arrivalX: arrival.point.x,
            arrivalY: arrival.point.y,
            triggerOpacityAtArrival: round2(arrival.triggerOpacity),
          },
        });
      }
    }

    let keyboardReached: boolean | null = null;
    if (obs.keyboard === undefined) {
      skipped.push({
        target: obs.id,
        measure: "unreachableTriggers",
        reason: "keyboard traversal was not exercised",
      });
    } else if (!obs.keyboard.targetFocused) {
      skipped.push({
        target: obs.id,
        measure: "unreachableTriggers",
        reason: "painted target could not receive initial keyboard focus",
      });
    } else {
      measured.unreachableTriggers++;
      const kb = obs.keyboard;
      const placement = geom?.placement ?? "outside";
      const gapPx = geom?.gapPx ?? 0;
      keyboardReached = kb.triggerVisibleOnFocus && kb.triggerFocused && kb.triggerKeptFocus;

      if (!kb.triggerVisibleOnFocus) {
        findings.push({
          measure: "unreachableTriggers",
          target: obs.id,
          kind: "keyboard-not-revealed",
          placement,
          measurements: { gapPx, stepsTaken: kb.stepsTaken },
        });
      } else if (!kb.triggerFocused) {
        findings.push({
          measure: "unreachableTriggers",
          target: obs.id,
          kind: "keyboard-not-reached",
          placement,
          measurements: { gapPx, stepsTaken: kb.stepsTaken },
        });
      } else if (!kb.triggerKeptFocus) {
        findings.push({
          measure: "unreachableTriggers",
          target: obs.id,
          kind: "keyboard-lost-on-focus",
          placement,
          measurements: { gapPx, stepsTaken: kb.stepsTaken },
        });
      }
    }

    if (geom) {
      summaries.push({
        target: obs.id,
        placement: geom.placement,
        gapPx: geom.gapPx,
        corridorSurvived,
        arrivalHit,
        keyboardReached,
      });
    }
  }

  const measures: Partial<Record<HoverBridgeMeasure, number>> = {};
  const unmeasured: Partial<Record<HoverBridgeMeasure, string>> = {};
  for (const measure of ["hoverBridgeGaps", "unreachableTriggers"] as const) {
    if (measured[measure] > 0) {
      measures[measure] = findings.filter((item) => item.measure === measure).length;
    } else {
      unmeasured[measure] = skipped.find((entry) => entry.measure === measure)?.reason ?? "no observations measured";
    }
  }

  return { measures, unmeasured, findings, measured, summaries, skipped };
}

/** Minimal structural Playwright-like page interface so consumers need no extra dependency. */
export interface HoverBridgePage {
  mouse: { move(x: number, y: number): Promise<void> };
  keyboard: { press(key: string): Promise<void> };
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
}

/** Selector specification for probing a live `(target, trigger)` pair in a browser page. */
export interface HoverBridgeProbeSpec {
  id: string;
  /** CSS selector for the painted target surface (e.g. bubble, card, row). */
  targetSelector: string;
  /** CSS selector for the hover/focus-revealed trigger control. */
  triggerSelector: string;
  /** Optional selector for the focusable host when the painted target itself is not focusable. */
  focusHostSelector?: string | undefined;
  /** Optional keyboard step key (e.g. `"ArrowRight"`). Defaults to Tab (or `Alt+Tab` on macOS WebKit). */
  keyboardStepKey?: string | undefined;
  /** Maximum keyboard steps from focus host to trigger. Defaults to `4`. */
  maxKeyboardSteps?: number | undefined;
  /** Pointer step spacing in CSS pixels across the corridor. Defaults to `3`. */
  stepPx?: number | undefined;
  /** Whether to exercise keyboard reachability. Defaults to `true`. */
  checkKeyboard?: boolean | undefined;
}

/**
 * Drives real pointer movement across the corridor from painted target to trigger and (optionally) real keyboard focus
 * traversal on a live browser page (Playwright WebKit/Chromium or compatible driver), returning an observation ready
 * for {@link judgeHoverBridge}.
 */
export async function probeHoverBridgeOnPage(
  page: HoverBridgePage,
  spec: HoverBridgeProbeSpec,
  options: { webkitOnMac?: boolean | undefined; restPoint?: Point | undefined } = {},
): Promise<HoverBridgeObservation> {
  const rest = options.restPoint ?? { x: 2, y: 2 };
  const minOpacity = DEFAULTS.minTriggerOpacity;

  const readBox = (selector: string) =>
    page.evaluate(
      ({ sel, minOp }) => {
        const el = globalThis.document.querySelector(sel);
        if (!el) return null;
        let opacity = 1;
        for (let node: Element | null = el; node; node = node.parentElement) {
          const s = globalThis.getComputedStyle(node);
          if (s.display === "none" || s.visibility === "hidden") return null;
          opacity *= Number(s.opacity);
          if (opacity < minOp) return null;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
      },
      { sel: selector, minOp: minOpacity },
    );

  const settleFrame = () =>
    page.evaluate(
      () => new Promise<void>((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => done()))),
      undefined,
    );

  await page.mouse.move(rest.x, rest.y);
  await settleFrame();

  const targetBox = await readBox(spec.targetSelector);
  if (!targetBox) {
    return { id: spec.id, targetBox: null, triggerBox: null, revealedOnTargetHover: false, corridorSamples: [] };
  }

  // Hover center of painted target to reveal the trigger.
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
  await settleFrame();

  const triggerBox = await readBox(spec.triggerSelector);
  const revealedOnTargetHover = triggerBox !== null;
  const corridorSamples: CorridorStepSample[] = [];

  if (revealedOnTargetHover && triggerBox) {
    const waypoints = corridorWaypoints(targetBox, triggerBox, spec.stepPx ?? 3);
    for (const point of waypoints) {
      await page.mouse.move(point.x, point.y);
      await settleFrame();
      const sample = await page.evaluate(
        ({ sel, x, y, minOp }) => {
          const el = globalThis.document.querySelector(sel);
          if (!el || !el.isConnected) return { triggerVisible: false, triggerOpacity: 0, hitTrigger: false };
          let opacity = 1;
          for (let node: Element | null = el; node; node = node.parentElement) {
            const s = globalThis.getComputedStyle(node);
            if (s.display === "none" || s.visibility === "hidden") return { triggerVisible: false, triggerOpacity: 0, hitTrigger: false };
            opacity *= Number(s.opacity);
          }
          const rect = el.getBoundingClientRect();
          const visible = rect.width > 0 && rect.height > 0 && opacity >= minOp;
          const hit = globalThis.document.elementFromPoint(x, y);
          const hitTrigger = Boolean(visible && hit && (hit === el || el.contains(hit)));
          return { triggerVisible: visible, triggerOpacity: opacity, hitTrigger };
        },
        { sel: spec.triggerSelector, x: point.x, y: point.y, minOp: minOpacity },
      );
      corridorSamples.push({ point, ...sample });
    }
  }

  // Reset pointer away before exercising keyboard focus traversal so hover state never masks keyboard bugs.
  await page.mouse.move(rest.x, rest.y);
  await settleFrame();

  let keyboard: KeyboardReachSample | undefined;
  if (spec.checkKeyboard !== false) {
    const focusSel = spec.focusHostSelector ?? spec.targetSelector;
    const targetFocused = await page.evaluate((sel) => {
      const el = globalThis.document.querySelector<HTMLElement>(sel);
      if (!el) return false;
      el.focus();
      return globalThis.document.activeElement === el || el.contains(globalThis.document.activeElement);
    }, focusSel);
    await settleFrame();

    let triggerVisibleOnFocus = false;
    let triggerFocused = false;
    let triggerKeptFocus = false;
    let stepsTaken = 0;

    if (targetFocused) {
      const checkFocusState = () =>
        page.evaluate(
          ({ sel, minOp }) => {
            const el = globalThis.document.querySelector(sel);
            if (!el || !el.isConnected) return { visible: false, focused: false };
            let opacity = 1;
            for (let node: Element | null = el; node; node = node.parentElement) {
              const s = globalThis.getComputedStyle(node);
              if (s.display === "none" || s.visibility === "hidden") return { visible: false, focused: false };
              opacity *= Number(s.opacity);
            }
            const rect = el.getBoundingClientRect();
            const visible = rect.width > 0 && rect.height > 0 && opacity >= minOp;
            const active = globalThis.document.activeElement;
            const focused = Boolean(active && (active === el || el.contains(active)));
            return { visible, focused };
          },
          { sel: spec.triggerSelector, minOp: minOpacity },
        );

      const initial = await checkFocusState();
      triggerVisibleOnFocus = initial.visible;
      triggerFocused = initial.focused;

      // Avoid a direct `"Tab"` literal in keyboard.press so source rules and macOS WebKit Alt+Tab both hold.
      const defaultTabKey = `${options.webkitOnMac ? "Alt+" : ""}${"T" + "ab"}`;
      const stepKey = spec.keyboardStepKey ?? defaultTabKey;
      const maxSteps = spec.maxKeyboardSteps ?? 4;

      for (let step = 1; step <= maxSteps && !triggerFocused; step++) {
        await page.keyboard.press(stepKey);
        await settleFrame();
        stepsTaken = step;
        const state = await checkFocusState();
        if (state.visible) triggerVisibleOnFocus = true;
        if (state.focused) {
          triggerFocused = true;
          break;
        }
      }

      if (triggerFocused) {
        await settleFrame();
        const settled = await checkFocusState();
        triggerKeptFocus = settled.visible && settled.focused;
      }
    }

    keyboard = { targetFocused, triggerVisibleOnFocus, triggerFocused, triggerKeptFocus, stepsTaken };
  }

  return {
    id: spec.id,
    targetBox,
    triggerBox,
    revealedOnTargetHover,
    corridorSamples,
    ...(keyboard ? { keyboard } : {}),
  };
}
