/** Raw RGBA pixel buffer (4 bytes per pixel, row-major), structurally compatible with `feel/gaps.mts`. */
export interface Pixels {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Bounding box in CSS pixels, structurally compatible with `feel/transition-check.ts`. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CornerName = "tl" | "tr" | "br" | "bl";
export type CornerContinuityMeasure = "cornerShadowCutoff" | "cornerBorderGap";
export type CornerShapeKind = "round" | "squircle" | "auto";
export type ShadowZone = "outer" | "inner" | "both";
export type CutoffAxis = "horizontal" | "vertical";
export type CutoffDirection = "outward-clip" | "inward-cutout";
export type TargetCoveragePolicy = "required" | "optional";
export type TargetCoverageStatus = "measured" | "unmeasured" | "intentionally-skipped";

/** Per-corner radii in CSS pixels. */
export interface CornerRadii {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

/** One rounded element to inspect in a rendered RGBA pixel buffer. */
export interface CornerContinuityTarget {
  /** Structural identifier for reports (never page text). */
  id: string;
  /** Element border box in CSS pixels (same coordinate space as `getBoundingClientRect()`). */
  box: Box;
  /** Corner radii in CSS pixels, either one shared radius or per-corner radii. */
  radii: number | CornerRadii;
  /** Device pixels per CSS pixel (`window.devicePixelRatio`). Defaults to 1. */
  scale?: number | undefined;
  /** Corners to inspect; defaults to all four corners meeting `minRadiusPx`. */
  corners?: readonly CornerName[] | undefined;
  /** Expected corner curve geometry. Defaults to `"round"`. */
  shape?: CornerShapeKind | undefined;
  /** Which checks to run for this target. Setting `false` is an explicit intentional skip. Defaults to both enabled. */
  checks?: { shadow?: boolean | undefined; border?: boolean | undefined } | undefined;
  /**
   * Coverage contract for enabled checks on this target.
   * - `"required"` (default): every enabled measure must measure `>= 1` corner (or all corners with `requireAllCorners`).
   * - `"optional"`: absent shadow/border ink is recorded as an intentional skip, while hard geometry/bounds errors still fail completeness.
   */
  coverage?: TargetCoveragePolicy | undefined;
  /** When true, every corner in `corners` must be measured for this target to count as complete. */
  requireAllCorners?: boolean | undefined;
  /** Shadow zones to inspect: outside/spandrel, inside the rounded corner, or both. Defaults to `"both"`. */
  shadowZone?: ShadowZone | undefined;
  /** CSS pixels outside the border box to inspect for shadow continuity. */
  marginPx?: number | undefined;
  /** Optional border width hint in CSS pixels; auto-probed from straight edges when omitted. */
  borderWidthPx?: number | undefined;
  /**
   * Optional per-target same-scene RGBA backdrop with this target's blurred/offset elevation shadows suppressed
   * (overrides `options.backdrop`). For surfaces styled with zero-blur `box-shadow` hairline rings (such as
   * Tailwind's `ring-1`: `0 0 0 1px`), use {@link suppressElevationShadows} instead of `box-shadow: none` so the
   * crisp 1px ring stays intact in the backdrop and is not misread as a shadow step.
   */
  backdrop?: Pixels | undefined;
}

/** Tuning thresholds for {@link measureCornerContinuity}. */
export interface CornerContinuityOptions {
  /** Minimum corner radius in CSS pixels required to inspect a corner. Defaults to 4. */
  minRadiusPx?: number | undefined;
  /** Minimum max-channel RGB delta (0..255) from background/interior to count as visible shadow ink. Defaults to 8. */
  minShadowVisibility?: number | undefined;
  /** Minimum border stroke ink (0..255) on both adjacent straight edges to count as a visible border. Defaults to 12. */
  minBorderVisibility?: number | undefined;
  /** Minimum abrupt channel step (0..255) across 1 CSS px to classify a shadow cutoff cliff. Defaults to 8. */
  minCutoffStep?: number | undefined;
  /** Minimum fractional drop (`step / hi`) across 1 CSS px at a shadow cutoff cliff. Defaults to 0.55. */
  minRelativeDrop?: number | undefined;
  /** Minimum ratio of cutoff step to adjacent smooth shadow gradient (`step / max(1, preSlope)`). Defaults to 2.2. */
  minKinkRatio?: number | undefined;
  /** Minimum contiguous arc fraction below coverage threshold to report a disappearing border arc. Defaults to 0.14. */
  minMissingArcFraction?: number | undefined;
  /** Minimum border coverage ratio relative to straight-edge stroke to count an arc angle as intact. Defaults to 0.24. */
  minArcCoverageRatio?: number | undefined;
  /** When true, every requested corner of every required target must be measured for completeness. Defaults to `false`. */
  requireAllCorners?: boolean | undefined;
  /**
   * Optional RGBA screenshot of the exact same scene with the target's own blurred/offset elevation shadows suppressed.
   * When supplied, shadow continuity is measured on `|image - backdrop|`, cancelling two-tone tracks, neighboring
   * surfaces, and busy backgrounds without false positives. Use {@link suppressElevationShadows} when capturing the
   * backdrop so zero-blur hairline rings (`0 0 0 1px`, e.g. `ring-1`) remain painted in both screenshots.
   */
  backdrop?: Pixels | undefined;
  /**
   * Minimum outer margin in CSS pixels required to evaluate outer shadow continuity.
   * Defaults to `5` in single-image mode (`3` when `backdrop` is supplied). Smaller margins report `unmeasured`
   * instead of a false-clean `0`.
   */
  minOuterMarginPx?: number | undefined;
  /**
   * Maximum tolerated outer-rim color spread (p95 - p5 max channel delta, 0..255) for single-image uniform-backdrop
   * analysis (and outer-rim alignment tolerance for `backdrop` mode). Defaults to `10`. Exceeding it in single-image
   * mode reports `unmeasured` rather than mistaking backdrop contrast for a shadow cutoff.
   */
  maxBackdropSpread?: number | undefined;
}

/** One detected shadow-cutoff or border-arc discontinuity finding. */
export interface CornerContinuityFinding {
  measure: CornerContinuityMeasure;
  target: string;
  corner: CornerName;
  /** `"outer"` or `"inner"` for shadow cutoffs; `"arc"` for corner border gaps. */
  zone: "outer" | "inner" | "arc";
  /** Axis of the straight shadow cutoff line (`"horizontal"` or `"vertical"`), present on `cornerShadowCutoff`. */
  axis?: CutoffAxis;
  /** Whether the shadow drops abruptly outward (clip) or jumps abruptly from an unshadowed cutout. */
  cutDirection?: CutoffDirection;
  /** Cut coordinate in image device pixels (y for horizontal cut, x for vertical cut). */
  cutCoordPx?: number;
  /** Cut coordinate in CSS pixels (y for horizontal cut, x for vertical cut). */
  cutCoordCssPx?: number;
  /** Numeric evidence for deterministic judging and debugging (never page text). */
  measurements: Record<string, number>;
}

/** Positive visibility readings recorded for one inspected corner. */
export interface CornerVisibility {
  target: string;
  corner: CornerName;
  outerShadowDelta: number;
  innerShadowDelta: number;
  horizontalBorderInk: number;
  verticalBorderInk: number;
}

/** Diagnostic record for a corner/measure skipped due to missing or insufficient signal. */
export interface CornerContinuitySkipped {
  target: string;
  corner: CornerName | "all";
  measure: CornerContinuityMeasure;
  reason: string;
}

/** Per-target coverage record for one measure. */
export interface CornerContinuityTargetCoverage {
  target: string;
  measuredCorners: number;
  requestedCorners: number;
  status: TargetCoverageStatus;
  reason?: string;
}

/** Per-measure target-level completeness summary. */
export interface CornerContinuityMeasureCompleteness {
  /** True only when at least one required target was requested and zero required targets went unmeasured. */
  complete: boolean;
  requestedTargets: number;
  measuredTargets: number;
  unmeasuredTargets: number;
  intentionallySkippedTargets: number;
  unmeasuredTargetIds: string[];
  targets: CornerContinuityTargetCoverage[];
}

/** Full result returned by {@link measureCornerContinuity}. */
export interface CornerContinuityResult {
  /**
   * Per-measure finding counts. When any required target is unmeasured:
   * - Clean `0` is withheld (omitted) so an incomplete run can never pass as clean.
   * - Real positive findings (`> 0`) are preserved alongside `unmeasured[measure]`.
   */
  measures: Partial<Record<CornerContinuityMeasure, number>>;
  /** Reason a measure could not be judged completely (set both when 0 targets measured and when any required target was skipped). */
  unmeasured: Partial<Record<CornerContinuityMeasure, string>>;
  /** All detected continuity defects, ordered deterministically by target, corner, measure, zone, axis. */
  findings: CornerContinuityFinding[];
  /** Positive visibility measurements for every geometry-valid corner. */
  visibility: CornerVisibility[];
  /** Count of corners that passed positive visibility and were judged per measure. */
  measuredCorners: Record<CornerContinuityMeasure, number>;
  /** Target-level completeness per measure, distinguishing intentional skips from unmeasured gaps. */
  completeness: Record<CornerContinuityMeasure, CornerContinuityMeasureCompleteness>;
  /** Per-corner reasons when a measure could not be judged on a corner. */
  skipped: CornerContinuitySkipped[];
}

type Rgb = [number, number, number];
type ResolvedNumericOptions = {
  minRadiusPx: number;
  minShadowVisibility: number;
  minBorderVisibility: number;
  minCutoffStep: number;
  minRelativeDrop: number;
  minKinkRatio: number;
  minMissingArcFraction: number;
  minArcCoverageRatio: number;
  requireAllCorners: boolean;
  minOuterMarginPx: number;
  maxBackdropSpread: number;
};
type ResolvedOptions = Omit<ResolvedNumericOptions, "minOuterMarginPx"> & {
  minOuterMarginPx: number | undefined;
  backdrop: Pixels | undefined;
};

const ALL_CORNERS: readonly CornerName[] = ["tl", "tr", "br", "bl"];

const DEFAULTS: ResolvedNumericOptions = {
  minRadiusPx: 4,
  minShadowVisibility: 8,
  minBorderVisibility: 12,
  minCutoffStep: 8,
  minRelativeDrop: 0.55,
  minKinkRatio: 2.2,
  minMissingArcFraction: 0.14,
  minArcCoverageRatio: 0.24,
  requireAllCorners: false,
  minOuterMarginPx: 5,
  maxBackdropSpread: 10,
};

const round2 = (value: number) => Math.round(value * 100) / 100;

function resolveRadii(radii: number | CornerRadii, box: Box): CornerRadii {
  const cap = Math.max(0, Math.min(box.width, box.height) / 2);
  const clamp = (value: number) => (Number.isFinite(value) && value > 0 ? Math.min(value, cap) : 0);
  if (typeof radii === "number") {
    const r = clamp(radii);
    return { tl: r, tr: r, br: r, bl: r };
  }
  return { tl: clamp(radii.tl), tr: clamp(radii.tr), br: clamp(radii.br), bl: clamp(radii.bl) };
}

function defaultMarginPx(radiusCss: number): number {
  return Math.max(20, Math.min(48, Math.round(radiusCss * 1.5)));
}

function rgbAt(image: Pixels, x: number, y: number): Rgb | null {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= image.width || iy >= image.height) return null;
  const offset = (iy * image.width + ix) * 4;
  return [image.data[offset]!, image.data[offset + 1]!, image.data[offset + 2]!];
}

function maxChannelDelta(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

function medianRgb(samples: readonly Rgb[]): Rgb | null {
  if (samples.length === 0) return null;
  const pick = (channel: 0 | 1 | 2) => {
    const sorted = samples.map((sample) => sample[channel]).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
  };
  return [pick(0), pick(1), pick(2)];
}

// Closest point on segment [a, b] to p, plus vector (p - closest) and its Euclidean length.
function segmentDeviation(p: Rgb, a: Rgb, b: Rgb): { vec: Rgb; dist: number; maxChan: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = 0;
  if (len2 > 1e-6) {
    t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const qx = a[0] + t * dx;
  const qy = a[1] + t * dy;
  const qz = a[2] + t * dz;
  const vx = p[0] - qx;
  const vy = p[1] - qy;
  const vz = p[2] - qz;
  return {
    vec: [vx, vy, vz],
    dist: Math.hypot(vx, vy, vz),
    maxChan: Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vz)),
  };
}

// Radius along angle theta in [0, pi/2] for a circular or CSS superellipse(2) (exponent 4) squircle corner.
function arcRadiusAt(radiusDev: number, theta: number, shape: CornerShapeKind): number {
  if (shape === "round") return radiusDev;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const denom = Math.pow(c * c * c * c + s * s * s * s, 0.25);
  return denom > 0 ? radiusDev / denom : radiusDev;
}

// Signed distance in device pixels from the element's rounded boundary in local corner coordinates (u, v).
// Negative inside the element, 0 on the boundary, positive outside (including inside the corner spandrel).
function signedDistFromBoundary(u: number, v: number, radiusDev: number, shape: CornerShapeKind): number {
  if (u <= 0 && v <= 0) return -radiusDev;
  if (u <= 0) return v - radiusDev;
  if (v <= 0) return u - radiusDev;
  const r = Math.hypot(u, v);
  const theta = Math.atan2(v, u);
  const rArc = shape === "auto" ? arcRadiusAt(radiusDev, theta, "round") : arcRadiusAt(radiusDev, theta, shape);
  return r - rArc;
}

// Maps local corner coordinates (u, v) outward from the corner arc center (cx, cy) back to image device pixels (x, y).
interface CornerFrame {
  corner: CornerName;
  cx: number;
  cy: number;
  sx: -1 | 1;
  sy: -1 | 1;
  radiusDev: number;
  radiusCss: number;
  scale: number;
  bw: number;
  bh: number;
}

function cornerFrame(target: CornerContinuityTarget, corner: CornerName, radiusCss: number): CornerFrame {
  const scale = target.scale ?? 1;
  const bx = target.box.x * scale;
  const by = target.box.y * scale;
  const bw = target.box.width * scale;
  const bh = target.box.height * scale;
  const radiusDev = radiusCss * scale;
  const left = corner === "tl" || corner === "bl";
  const top = corner === "tl" || corner === "tr";
  return {
    corner,
    cx: left ? bx + radiusDev : bx + bw - radiusDev,
    cy: top ? by + radiusDev : by + bh - radiusDev,
    sx: left ? -1 : 1,
    sy: top ? -1 : 1,
    radiusDev,
    radiusCss,
    scale,
    bw,
    bh,
  };
}

const toImageX = (frame: CornerFrame, u: number) => frame.cx + frame.sx * u;
const toImageY = (frame: CornerFrame, v: number) => frame.cy + frame.sy * v;

interface StraightBorderSample {
  ink: number;
  vec: Rgb;
  peakOffset: number;
  widthDev: number;
}

// Probes one straight edge adjacent to the corner to measure border ink, stroke direction vector, and stroke width.
// Samples strictly on the border-box side (across <= 0) against the immediate exterior right outside that edge (+1..+3 CSS px)
// so an outer drop shadow (even a tightly clipped one) never masquerades as a border stroke.
function probeStraightEdge(
  image: Pixels,
  frame: CornerFrame,
  edge: "horizontal" | "vertical",
  cIn: Rgb,
  borderHintDev: number,
): StraightBorderSample {
  const { radiusDev, scale, bw, bh } = frame;
  const availableSide = Math.max(0, (edge === "horizontal" ? bw : bh) / 2 - radiusDev);
  const start = Math.round(Math.max(2 * scale, Math.min(4 * scale, availableSide * 0.25)));
  const end = Math.round(Math.min(Math.max(start + 2 * scale, 14 * scale), availableSide));
  const searchIn = Math.ceil(borderHintDev + 2 * scale);
  const outMin = Math.max(1, Math.ceil(scale));
  const outMax = Math.max(outMin + 1, Math.ceil(2.5 * scale));

  if (end <= start) return { ink: 0, vec: [0, 0, 0], peakOffset: 0, widthDev: 0 };

  const edgeOutSamples: Rgb[] = [];
  const offsetSamples = new Map<number, Rgb[]>();
  for (let along = start; along <= end; along++) {
    for (let k = outMin; k <= outMax; k++) {
      const across = k - 0.5;
      const u = edge === "horizontal" ? -along - 0.5 : radiusDev + across;
      const v = edge === "horizontal" ? radiusDev + across : -along - 0.5;
      const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
      if (px) edgeOutSamples.push(px);
    }
    for (let k = 1; k <= searchIn; k++) {
      const across = -k + 0.5;
      const u = edge === "horizontal" ? -along - 0.5 : radiusDev + across;
      const v = edge === "horizontal" ? radiusDev + across : -along - 0.5;
      const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
      if (!px) continue;
      let list = offsetSamples.get(k);
      if (!list) {
        list = [];
        offsetSamples.set(k, list);
      }
      list.push(px);
    }
  }

  const cOutEdge = medianRgb(edgeOutSamples);
  if (!cOutEdge) return { ink: 0, vec: [0, 0, 0], peakOffset: 0, widthDev: 0 };

  let bestInk = 0;
  let bestVec: Rgb = [0, 0, 0];
  let bestOffset = 0;
  const profile: Array<{ across: number; ink: number }> = [];

  for (let k = 1; k <= searchIn; k++) {
    const samples = offsetSamples.get(k);
    if (!samples || samples.length === 0) continue;
    const med = medianRgb(samples)!;
    const dev = segmentDeviation(med, cIn, cOutEdge);
    profile.push({ across: -k + 0.5, ink: dev.maxChan });
    if (dev.maxChan > bestInk) {
      bestInk = dev.maxChan;
      bestVec = dev.vec;
      bestOffset = -k + 0.5;
    }
  }

  const widthDev = bestInk > 0 ? profile.filter((entry) => entry.ink >= bestInk * 0.35).length : 0;
  return { ink: bestInk, vec: bestVec, peakOffset: bestOffset, widthDev };
}

// Samples median interior surface color and local exterior color along the straight edges near the corner.
function sampleCornerSurfaces(
  image: Pixels,
  frame: CornerFrame,
  borderHintDev: number,
): { cIn: Rgb | null; cOutLocal: Rgb | null } {
  const { radiusDev, scale, bw, bh } = frame;
  const inMin = Math.ceil(borderHintDev + 3 * scale);
  const inMax = Math.ceil(borderHintDev + 7 * scale);
  const outMin = Math.ceil(3 * scale);
  const outMax = Math.ceil(6 * scale);
  const sideH = Math.max(0, bw / 2 - radiusDev);
  const sideV = Math.max(0, bh / 2 - radiusDev);

  const inSamples: Rgb[] = [];
  const outSamples: Rgb[] = [];

  // Sample interior away from the border stroke along both straight sides and around the arc center.
  const pushIn = (u: number, v: number) => {
    const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
    if (px) inSamples.push(px);
  };
  const pushOut = (u: number, v: number) => {
    const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
    if (px) outSamples.push(px);
  };

  for (let along = Math.round(2 * scale); along <= Math.round(Math.min(12 * scale, sideH)); along++) {
    for (let depth = inMin; depth <= inMax; depth++) {
      if (radiusDev - depth > -bh / 2 + radiusDev) pushIn(-along, radiusDev - depth);
    }
    for (let depth = outMin; depth <= outMax; depth++) pushOut(-along, radiusDev + depth);
  }
  for (let along = Math.round(2 * scale); along <= Math.round(Math.min(12 * scale, sideV)); along++) {
    for (let depth = inMin; depth <= inMax; depth++) {
      if (radiusDev - depth > -bw / 2 + radiusDev) pushIn(radiusDev - depth, -along);
    }
    for (let depth = outMin; depth <= outMax; depth++) pushOut(radiusDev + depth, -along);
  }
  // Fallback interior samples near arc center for compact elements (e.g. pills with short straight segments).
  if (inSamples.length < 4) {
    const step = Math.max(1, Math.round(scale));
    for (let u = -2 * step; u <= 2 * step; u += step) {
      for (let v = -2 * step; v <= 2 * step; v += step) {
        if (Math.hypot(Math.max(0, u), Math.max(0, v)) < radiusDev - inMin) pushIn(u, v);
      }
    }
  }

  return { cIn: medianRgb(inSamples), cOutLocal: medianRgb(outSamples) };
}

// Samples the full outer perimeter (vertical and horizontal rims) of the shadow inspection window to estimate the
// unshadowed outer background and measure backdrop uniformity (p95 - p5 max channel spread across the rim).
function sampleOuterBackground(
  image: Pixels,
  frame: CornerFrame,
  marginDev: number,
  sideExtendU: number,
  sideExtendV: number,
  maxSpread: number,
): { color: Rgb; spread: number; uniform: boolean } | null {
  const { radiusDev, scale } = frame;
  const maxCoord = radiusDev + marginDev;
  const rim = Math.max(2, Math.round(3 * scale));
  const cornerSamples: Rgb[] = [];
  const rimSamples: Rgb[] = [];

  for (let u = Math.round(maxCoord - rim); u <= Math.round(maxCoord); u++) {
    for (let v = Math.round(maxCoord - rim); v <= Math.round(maxCoord); v++) {
      const px = rgbAt(image, toImageX(frame, u + 0.5), toImageY(frame, v + 0.5));
      if (px) cornerSamples.push(px);
    }
  }

  for (let v = -sideExtendV; v <= Math.round(maxCoord); v++) {
    const px = rgbAt(image, toImageX(frame, Math.round(maxCoord) + 0.5), toImageY(frame, v + 0.5));
    if (px) rimSamples.push(px);
  }
  for (let u = -sideExtendU; u <= Math.round(maxCoord); u++) {
    const px = rgbAt(image, toImageX(frame, u + 0.5), toImageY(frame, Math.round(maxCoord) + 0.5));
    if (px) rimSamples.push(px);
  }

  const all = rimSamples.length >= 4 ? rimSamples : cornerSamples;
  const color = medianRgb(cornerSamples.length >= 4 ? cornerSamples : all);
  if (!color || all.length === 0) return null;

  let spread = 0;
  for (const channel of [0, 1, 2] as const) {
    const sorted = all.map((sample) => sample[channel]).sort((a, b) => a - b);
    const p5 = sorted[Math.floor((sorted.length - 1) * 0.05)]!;
    const p95 = sorted[Math.floor((sorted.length - 1) * 0.95)]!;
    if (p95 - p5 > spread) spread = p95 - p5;
  }

  return { color, spread: round2(spread), uniform: spread <= maxSpread };
}

// Verifies that `backdrop` matches `image` along the unshadowed outer rim of the corner window (guards against
// scene shifts, animations, or unrelated screenshots being passed as `options.backdrop`).
function checkBackdropRimAlignment(
  image: Pixels,
  backdrop: Pixels,
  frame: CornerFrame,
  marginDev: number,
  sideExtendU: number,
  sideExtendV: number,
  maxMismatch: number,
): { aligned: boolean; p90Delta: number; samples: number } {
  const { radiusDev } = frame;
  const maxCoord = Math.round(radiusDev + marginDev);
  const deltas: number[] = [];

  for (let v = -sideExtendV; v <= maxCoord; v++) {
    const a = rgbAt(image, toImageX(frame, maxCoord + 0.5), toImageY(frame, v + 0.5));
    const b = rgbAt(backdrop, toImageX(frame, maxCoord + 0.5), toImageY(frame, v + 0.5));
    if (a && b) deltas.push(maxChannelDelta(a, b));
  }
  for (let u = -sideExtendU; u <= maxCoord; u++) {
    const a = rgbAt(image, toImageX(frame, u + 0.5), toImageY(frame, maxCoord + 0.5));
    const b = rgbAt(backdrop, toImageX(frame, u + 0.5), toImageY(frame, maxCoord + 0.5));
    if (a && b) deltas.push(maxChannelDelta(a, b));
  }

  if (deltas.length < 4) return { aligned: false, p90Delta: 255, samples: deltas.length };
  deltas.sort((a, b) => a - b);
  const p50 = deltas[Math.floor((deltas.length - 1) * 0.5)]!;
  return { aligned: p50 <= maxMismatch, p90Delta: round2(p50), samples: deltas.length };
}

interface DetectedCutoff {
  axis: CutoffAxis;
  direction: CutoffDirection;
  localCoord: number;
  imageCoordPx: number;
  imageCoordCssPx: number;
  runLengthCssPx: number;
  maxStepDelta: number;
  maxKinkRatio: number;
  meanShadowBefore: number;
  meanShadowAfter: number;
}

// Scans a 2D shadow magnitude grid D[row][col] (indexed by vIdx in 0..vLen-1, uIdx in 0..uLen-1) for coherent
// axis-aligned discontinuity cliffs (both outward clip drops and inward cutout jumps).
function detectAxisCutoffs(
  grid: Float32Array,
  valid: Uint8Array,
  uMin: number,
  vMin: number,
  uLen: number,
  vLen: number,
  frame: CornerFrame,
  zone: "outer" | "inner",
  options: ResolvedOptions,
  isolatedByBackdrop: boolean,
): { cutoffs: DetectedCutoff[]; evaluatedLines: number } {
  const { scale, radiusCss, radiusDev } = frame;
  const gap = Math.max(1, Math.round(scale));
  const minRunCssPx = Math.max(4, Math.min(8, radiusCss * 0.35));
  const minRunDev = Math.max(3, Math.ceil(minRunCssPx * scale));
  // Total termination straight to zero (lo <= 1, flat after, >= 85% drop) strictly violates Gaussian convexity
  // (kink <= 1.0) at a lower ratio than partial drops, catching tight 2-3px clips on narrow-blur active thumbs.
  const totalTerminationKink = Math.min(options.minKinkRatio, 1.35);

  const at = (ui: number, vi: number) => grid[vi * uLen + ui]!;
  const ok = (ui: number, vi: number) => ui >= 0 && vi >= 0 && ui < uLen && vi < vLen && valid[vi * uLen + ui] === 1;

  // In the inner zone (and in single-image outer mode beyond the immediate box edge), a flat solid-filled neighboring
  // surface has zero gradient behind its edge, whereas a clipped shadow decays smoothly on the shadowed side.
  const hasShadowTail = (
    axis: CutoffAxis,
    baseU: number,
    baseV: number,
    tailDir: -1 | 1,
    anchorVal: number,
    localCoord: number,
  ): boolean => {
    if (isolatedByBackdrop && zone === "outer") return true;
    let lo = anchorVal;
    let hi = anchorVal;
    let seen = 0;
    for (let k = 1; k <= 4; k++) {
      const ui = axis === "vertical" ? baseU + tailDir * k * gap : baseU;
      const vi = axis === "horizontal" ? baseV + tailDir * k * gap : baseV;
      if (!ok(ui, vi)) break;
      const value = at(ui, vi);
      if (value < lo) lo = value;
      if (value > hi) hi = value;
      seen++;
    }
    if (zone === "inner") return seen >= 2 && hi - lo >= 2;
    // In single-image outer mode, guard against an enclosed flat solid neighboring surface past the immediate edge.
    if (localCoord > radiusDev + 4 * scale && seen >= 2 && hi - lo < 1.5) return false;
    return true;
  };

  interface CliffSample {
    pos: number;
    step: number;
    kink: number;
    hi: number;
    lo: number;
  }

  let evaluatedLines = 0;

  const scanAxis = (axis: CutoffAxis, direction: CutoffDirection): DetectedCutoff[] => {
    const primaryLen = axis === "vertical" ? uLen : vLen;
    const secondaryLen = axis === "vertical" ? vLen : uLen;
    const candidates: DetectedCutoff[] = [];

    for (let p = gap; p < primaryLen - gap; p++) {
      const localCoord = (axis === "vertical" ? uMin : vMin) + p + gap / 2;
      // An outer `inward-cutout` (square shadow wrapper around a rounded card) occurs at the target's own bounding box
      // spandrel, never far outside where a neighboring card or bubble sits.
      if (zone === "outer" && direction === "inward-cutout" && localCoord > radiusDev + 2.5 * scale) continue;

      const hits: CliffSample[] = [];
      let validStencils = 0;

      for (let s = 0; s < secondaryLen; s++) {
        const aU = axis === "vertical" ? p : s;
        const aV = axis === "vertical" ? s : p;
        const bU = axis === "vertical" ? p + gap : s;
        const bV = axis === "vertical" ? s : p + gap;
        if (!ok(aU, aV) || !ok(bU, bV)) continue;

        const aVal = at(aU, aV);
        const bVal = at(bU, bV);

        if (direction === "outward-clip") {
          const preU = axis === "vertical" ? p - gap : s;
          const preV = axis === "vertical" ? s : p - gap;
          if (!ok(preU, preV)) continue;
          validStencils++;

          const step = aVal - bVal;
          if (aVal < options.minCutoffStep || step < options.minCutoffStep) continue;
          if (step / aVal < options.minRelativeDrop || bVal > Math.max(3, aVal * 0.45)) continue;

          const preVal = at(preU, preV);
          // An outward shadow cutoff terminates a shadow coming from the target side, not an unrelated bump rising outward.
          if (zone === "outer" && preVal < aVal - 2) continue;
          const preSlope = Math.abs(preVal - aVal);

          const postU = axis === "vertical" ? p + 2 * gap : s;
          const postV = axis === "vertical" ? s : p + 2 * gap;
          const postSlope = ok(postU, postV) ? Math.abs(bVal - at(postU, postV)) : 0;
          if (postSlope > Math.max(2, step * 0.25)) continue;

          const kink = step / Math.max(1, preSlope);
          const totalTermination = bVal <= 1 && postSlope <= 1 && step / aVal >= 0.85;
          if (kink < (totalTermination ? totalTerminationKink : options.minKinkRatio)) continue;
          if (!hasShadowTail(axis, aU, aV, -1, aVal, localCoord)) continue;

          hits.push({ pos: s, step, kink, hi: aVal, lo: bVal });
        } else {
          const postU = axis === "vertical" ? p + 2 * gap : s;
          const postV = axis === "vertical" ? s : p + 2 * gap;
          if (!ok(postU, postV)) continue;
          validStencils++;

          const step = bVal - aVal;
          if (bVal < options.minCutoffStep || step < options.minCutoffStep) continue;
          if (step / bVal < options.minRelativeDrop || aVal > Math.max(3, bVal * 0.45)) continue;

          const postSlope = Math.abs(bVal - at(postU, postV));

          const preU = axis === "vertical" ? p - gap : s;
          const preV = axis === "vertical" ? s : p - gap;
          const preSlope = ok(preU, preV) ? Math.abs(aVal - at(preU, preV)) : 0;
          if (preSlope > Math.max(2, step * 0.25)) continue;

          const kink = step / Math.max(1, postSlope);
          const totalTermination = aVal <= 1 && preSlope <= 1 && step / bVal >= 0.85;
          if (kink < (totalTermination ? totalTerminationKink : options.minKinkRatio)) continue;
          if (!hasShadowTail(axis, bU, bV, 1, bVal, localCoord)) continue;

          hits.push({ pos: s, step, kink, hi: bVal, lo: aVal });
        }
      }

      if (direction === "outward-clip" && validStencils >= minRunDev) evaluatedLines++;

      // Group contiguous runs along the secondary axis (allowing up to 1 CSS px single-sample jitter).
      let start = 0;
      while (start < hits.length) {
        let end = start;
        while (end + 1 < hits.length && hits[end + 1]!.pos - hits[end]!.pos <= Math.max(1, gap)) end++;
        const runSpan = hits[end]!.pos - hits[start]!.pos + 1;
        const count = end - start + 1;
        if (runSpan >= minRunDev && count >= Math.ceil(minRunDev * 0.75)) {
          const slice = hits.slice(start, end + 1);
          const imageCoordPx = axis === "vertical" ? toImageX(frame, localCoord) : toImageY(frame, localCoord);
          const maxStepDelta = Math.max(...slice.map((item) => item.step));
          const maxKinkRatio = Math.max(...slice.map((item) => item.kink));
          const meanShadowBefore = slice.reduce((sum, item) => sum + item.hi, 0) / slice.length;
          const meanShadowAfter = slice.reduce((sum, item) => sum + item.lo, 0) / slice.length;
          candidates.push({
            axis,
            direction,
            localCoord,
            imageCoordPx: round2(imageCoordPx),
            imageCoordCssPx: round2(imageCoordPx / scale),
            runLengthCssPx: round2(runSpan / scale),
            maxStepDelta: round2(maxStepDelta),
            maxKinkRatio: round2(maxKinkRatio),
            meanShadowBefore: round2(meanShadowBefore),
            meanShadowAfter: round2(meanShadowAfter),
          });
        }
        start = end + 1;
      }
    }

    // Deduplicate adjacent parallel cut lines belonging to the same physical edge (within 2.5 CSS px).
    const deduped: DetectedCutoff[] = [];
    const sorted = [...candidates].sort((a, b) => a.localCoord - b.localCoord);
    for (const candidate of sorted) {
      const prev = deduped[deduped.length - 1];
      if (prev && Math.abs(candidate.localCoord - prev.localCoord) <= 2.5 * gap) {
        const score = (item: DetectedCutoff) => item.runLengthCssPx * item.maxStepDelta;
        if (score(candidate) > score(prev)) deduped[deduped.length - 1] = candidate;
      } else {
        deduped.push(candidate);
      }
    }
    return deduped;
  };

  return {
    cutoffs: [
      ...scanAxis("vertical", "outward-clip"),
      ...scanAxis("vertical", "inward-cutout"),
      ...scanAxis("horizontal", "outward-clip"),
      ...scanAxis("horizontal", "inward-cutout"),
    ],
    evaluatedLines,
  };
}

// Inspects shadow continuity around (outer + spandrel) and/or inside one rounded corner.
function inspectCornerShadow(
  image: Pixels,
  target: CornerContinuityTarget,
  frame: CornerFrame,
  cIn: Rgb | null,
  options: ResolvedOptions,
): {
  outerShadowDelta: number;
  innerShadowDelta: number;
  measured: boolean;
  reason?: string;
  findings: CornerContinuityFinding[];
} {
  const { radiusDev, radiusCss, scale, bw, bh } = frame;
  const shape = target.shape ?? "round";
  const shadowZone = target.shadowZone ?? "both";
  const backdrop = target.backdrop ?? options.backdrop;
  const hasBackdrop = backdrop !== undefined;
  const minOuterMarginPx = options.minOuterMarginPx ?? (hasBackdrop ? 3 : DEFAULTS.minOuterMarginPx);
  const marginCss = target.marginPx ?? defaultMarginPx(radiusCss);
  const marginDev = Math.round(marginCss * scale);
  const borderHintDev = (target.borderWidthPx ?? 2) * scale;
  // With a same-backdrop reference, the target's own antialiased edge cancels between `image` and `backdrop`,
  // allowing tight 2-3px clips to be observed from the first pixel outside the boundary.
  const edgeGuard = hasBackdrop ? 0 : Math.max(1, scale);
  const innerGuard = hasBackdrop ? Math.max(1, Math.ceil(borderHintDev + scale)) : Math.max(2, Math.ceil(borderHintDev + 2 * scale));
  const sideExtendU = Math.round(Math.min(radiusDev, Math.max(0, bw / 2 - radiusDev)));
  const sideExtendV = Math.round(Math.min(radiusDev, Math.max(0, bh / 2 - radiusDev)));

  let outerShadowDelta = 0;
  let innerShadowDelta = 0;
  const findings: CornerContinuityFinding[] = [];
  let outerChecked = false;
  let innerChecked = false;
  let outerReason: string | undefined;

  if (hasBackdrop && (backdrop.width !== image.width || backdrop.height !== image.height || backdrop.data.length < backdrop.width * backdrop.height * 4)) {
    return {
      outerShadowDelta: 0,
      innerShadowDelta: 0,
      measured: false,
      reason: "backdrop pixel buffer dimensions do not match image",
      findings,
    };
  }

  if (hasBackdrop && marginCss >= minOuterMarginPx) {
    const alignment = checkBackdropRimAlignment(
      image,
      backdrop,
      frame,
      marginDev,
      sideExtendU,
      sideExtendV,
      options.maxBackdropSpread,
    );
    if (!alignment.aligned) {
      return {
        outerShadowDelta: 0,
        innerShadowDelta: 0,
        measured: false,
        reason: `backdrop image does not align with target image on outer rim (p50 delta ${alignment.p90Delta} > ${options.maxBackdropSpread})`,
        findings,
      };
    }
  }

  if (shadowZone === "outer" || shadowZone === "both") {
    if (marginCss < minOuterMarginPx) {
      outerReason = `outer shadow margin ${round2(marginCss)}px is below minimum ${minOuterMarginPx}px required to sample shadow continuity`;
    } else if (hasBackdrop) {
      const uMin = -sideExtendU;
      const uMax = Math.round(radiusDev + marginDev);
      const vMin = -sideExtendV;
      const vMax = Math.round(radiusDev + marginDev);
      const uLen = uMax - uMin + 1;
      const vLen = vMax - vMin + 1;
      const grid = new Float32Array(uLen * vLen);
      const valid = new Uint8Array(uLen * vLen);
      let validCount = 0;

      for (let vi = 0; vi < vLen; vi++) {
        const v = vMin + vi + 0.5;
        for (let ui = 0; ui < uLen; ui++) {
          const u = uMin + ui + 0.5;
          const dist = signedDistFromBoundary(u, v, radiusDev, shape);
          if (dist <= edgeGuard) continue;
          if (shape === "auto" && u > 0 && v > 0) {
            const sqDist = signedDistFromBoundary(u, v, radiusDev, "squircle");
            if (sqDist <= edgeGuard) continue;
          }
          const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
          const ref = rgbAt(backdrop, toImageX(frame, u), toImageY(frame, v));
          if (!px || !ref) continue;
          const delta = maxChannelDelta(px, ref);
          const idx = vi * uLen + ui;
          grid[idx] = delta;
          valid[idx] = 1;
          validCount++;
          if (delta > outerShadowDelta) outerShadowDelta = delta;
        }
      }

      if (validCount > 0 && outerShadowDelta >= options.minShadowVisibility) {
        const { cutoffs, evaluatedLines } = detectAxisCutoffs(grid, valid, uMin, vMin, uLen, vLen, frame, "outer", options, true);
        if (evaluatedLines === 0) {
          outerReason = "insufficient valid outer shadow stencil samples; increase marginPx";
        } else {
          outerChecked = true;
          for (const cut of cutoffs) {
            findings.push({
              measure: "cornerShadowCutoff",
              target: target.id,
              corner: frame.corner,
              zone: "outer",
              axis: cut.axis,
              cutDirection: cut.direction,
              cutCoordPx: cut.imageCoordPx,
              cutCoordCssPx: cut.imageCoordCssPx,
              measurements: {
                runLengthCssPx: cut.runLengthCssPx,
                maxStepDelta: cut.maxStepDelta,
                maxKinkRatio: cut.maxKinkRatio,
                meanShadowBefore: cut.meanShadowBefore,
                meanShadowAfter: cut.meanShadowAfter,
                outerShadowDelta: round2(outerShadowDelta),
                backdropIsolated: 1,
                scale,
              },
            });
          }
        }
      }
    } else {
      const bg = sampleOuterBackground(image, frame, marginDev, sideExtendU, sideExtendV, options.maxBackdropSpread);
      if (!bg) {
        outerReason = "could not sample outer background around corner";
      } else if (!bg.uniform) {
        outerReason = `non-uniform or busy backdrop around corner (outer rim spread ${bg.spread} > ${options.maxBackdropSpread}); pass options.backdrop (same scene without target shadow) to isolate shadow continuity`;
      } else {
        const cBg = bg.color;
        const uMin = -sideExtendU;
        const uMax = Math.round(radiusDev + marginDev);
        const vMin = -sideExtendV;
        const vMax = Math.round(radiusDev + marginDev);
        const uLen = uMax - uMin + 1;
        const vLen = vMax - vMin + 1;
        const grid = new Float32Array(uLen * vLen);
        const valid = new Uint8Array(uLen * vLen);
        let validCount = 0;

        for (let vi = 0; vi < vLen; vi++) {
          const v = vMin + vi + 0.5;
          for (let ui = 0; ui < uLen; ui++) {
            const u = uMin + ui + 0.5;
            const dist = signedDistFromBoundary(u, v, radiusDev, shape);
            if (dist <= edgeGuard) continue;
            // Exclude pixels that could belong to a squircle curve when shape is `"auto"`.
            if (shape === "auto" && u > 0 && v > 0) {
              const sqDist = signedDistFromBoundary(u, v, radiusDev, "squircle");
              if (sqDist <= edgeGuard) continue;
            }
            const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
            if (!px) continue;
            const delta = maxChannelDelta(px, cBg);
            const idx = vi * uLen + ui;
            grid[idx] = delta;
            valid[idx] = 1;
            validCount++;
            if (delta > outerShadowDelta) outerShadowDelta = delta;
          }
        }

        if (validCount > 0 && outerShadowDelta >= options.minShadowVisibility) {
          const { cutoffs, evaluatedLines } = detectAxisCutoffs(grid, valid, uMin, vMin, uLen, vLen, frame, "outer", options, false);
          if (evaluatedLines === 0) {
            outerReason = "insufficient valid outer shadow stencil samples; increase marginPx";
          } else {
            outerChecked = true;
            for (const cut of cutoffs) {
              findings.push({
                measure: "cornerShadowCutoff",
                target: target.id,
                corner: frame.corner,
                zone: "outer",
                axis: cut.axis,
                cutDirection: cut.direction,
                cutCoordPx: cut.imageCoordPx,
                cutCoordCssPx: cut.imageCoordCssPx,
                measurements: {
                  runLengthCssPx: cut.runLengthCssPx,
                  maxStepDelta: cut.maxStepDelta,
                  maxKinkRatio: cut.maxKinkRatio,
                  meanShadowBefore: cut.meanShadowBefore,
                  meanShadowAfter: cut.meanShadowAfter,
                  outerShadowDelta: round2(outerShadowDelta),
                  backdropIsolated: 0,
                  scale,
                },
              });
            }
          }
        }
      }
    }
  }

  if (shadowZone === "inner" || shadowZone === "both") {
    // Sample deep interior near the inner quadrant (furthest from the corner arc) so an inset shadow near the arc
    // stands out cleanly against the flat surface color.
    const innerPadU = sideExtendU;
    const innerPadV = sideExtendV;
    const deepSamples: Rgb[] = [];
    const deepRange = Math.max(2, Math.round(4 * scale));
    for (let u = -innerPadU; u <= -innerPadU + deepRange; u++) {
      for (let v = -innerPadV; v <= -innerPadV + deepRange; v++) {
        if (signedDistFromBoundary(u, v, radiusDev, shape) < -innerGuard) {
          const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
          if (px) deepSamples.push(px);
        }
      }
    }
    const innerRef = medianRgb(deepSamples) ?? cIn;
    if (hasBackdrop || innerRef) {
      const uMin = -innerPadU;
      const uMax = Math.round(radiusDev);
      const vMin = -innerPadV;
      const vMax = Math.round(radiusDev);
      const uLen = uMax - uMin + 1;
      const vLen = vMax - vMin + 1;
      const grid = new Float32Array(uLen * vLen);
      const valid = new Uint8Array(uLen * vLen);
      let validCount = 0;

      for (let vi = 0; vi < vLen; vi++) {
        const v = vMin + vi + 0.5;
        for (let ui = 0; ui < uLen; ui++) {
          const u = uMin + ui + 0.5;
          const dist = signedDistFromBoundary(u, v, radiusDev, shape);
          if (dist >= -innerGuard) continue;
          const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
          if (!px) continue;
          const ref = hasBackdrop ? rgbAt(backdrop, toImageX(frame, u), toImageY(frame, v)) : innerRef;
          if (!ref) continue;
          const delta = maxChannelDelta(px, ref);
          const idx = vi * uLen + ui;
          grid[idx] = delta;
          valid[idx] = 1;
          validCount++;
          if (delta > innerShadowDelta) innerShadowDelta = delta;
        }
      }

      if (validCount > 0 && innerShadowDelta >= options.minShadowVisibility) {
        const { cutoffs, evaluatedLines } = detectAxisCutoffs(grid, valid, uMin, vMin, uLen, vLen, frame, "inner", options, hasBackdrop);
        if (evaluatedLines > 0) {
          innerChecked = true;
          for (const cut of cutoffs) {
            findings.push({
              measure: "cornerShadowCutoff",
              target: target.id,
              corner: frame.corner,
              zone: "inner",
              axis: cut.axis,
              cutDirection: cut.direction,
              cutCoordPx: cut.imageCoordPx,
              cutCoordCssPx: cut.imageCoordCssPx,
              measurements: {
                runLengthCssPx: cut.runLengthCssPx,
                maxStepDelta: cut.maxStepDelta,
                maxKinkRatio: cut.maxKinkRatio,
                meanShadowBefore: cut.meanShadowBefore,
                meanShadowAfter: cut.meanShadowAfter,
                innerShadowDelta: round2(innerShadowDelta),
                backdropIsolated: hasBackdrop ? 1 : 0,
                scale,
              },
            });
          }
        }
      }
    }
  }

  const measured = outerChecked || innerChecked;
  return {
    outerShadowDelta: round2(outerShadowDelta),
    innerShadowDelta: round2(innerShadowDelta),
    measured,
    ...(!measured
      ? { reason: outerReason ?? `no visible shadow ink >= ${options.minShadowVisibility} detected in ${shadowZone} corner zone` }
      : {}),
    findings,
  };
}

// Inspects border stroke continuity along the corner arc from 5 deg to 85 deg, anchored against both straight edges.
function inspectCornerBorderArc(
  image: Pixels,
  target: CornerContinuityTarget,
  frame: CornerFrame,
  cIn: Rgb | null,
  cOutLocal: Rgb | null,
  options: ResolvedOptions,
): {
  horizontalBorderInk: number;
  verticalBorderInk: number;
  measured: boolean;
  reason?: string;
  finding?: CornerContinuityFinding;
} {
  const { radiusDev, scale } = frame;
  const shape = target.shape ?? "round";
  const borderHintDev = (target.borderWidthPx ?? 2) * scale;

  if (!cIn || !cOutLocal) {
    return { horizontalBorderInk: 0, verticalBorderInk: 0, measured: false, reason: "could not sample interior/exterior reference surfaces" };
  }

  const horiz = probeStraightEdge(image, frame, "horizontal", cIn, borderHintDev);
  const vert = probeStraightEdge(image, frame, "vertical", cIn, borderHintDev);

  if (horiz.ink < options.minBorderVisibility || vert.ink < options.minBorderVisibility) {
    return {
      horizontalBorderInk: round2(horiz.ink),
      verticalBorderInk: round2(vert.ink),
      measured: false,
      reason: `adjacent straight edges do not both draw a visible border >= ${options.minBorderVisibility} (h=${round2(horiz.ink)}, v=${round2(vert.ink)})`,
    };
  }

  // Average the two straight-edge stroke vectors into the expected border ink direction.
  const refVec: Rgb = [
    (horiz.vec[0] + vert.vec[0]) / 2,
    (horiz.vec[1] + vert.vec[1]) / 2,
    (horiz.vec[2] + vert.vec[2]) / 2,
  ];
  const refLen2 = refVec[0] * refVec[0] + refVec[1] * refVec[1] + refVec[2] * refVec[2];
  if (refLen2 < 1) {
    return {
      horizontalBorderInk: round2(horiz.ink),
      verticalBorderInk: round2(vert.ink),
      measured: false,
      reason: "straight-edge borders have opposing color vectors",
    };
  }

  const detectedWidth = Math.max(horiz.widthDev, vert.widthDev, scale);
  const radialIn = Math.ceil(detectedWidth + 2 * scale);
  const radialOut = Math.ceil(2 * scale);
  const startDeg = 6;
  const endDeg = 84;
  const samplesCount = Math.max(20, Math.ceil(((Math.PI / 2) * radiusDev) / Math.max(1, scale * 0.75)));
  const coverages: Array<{ deg: number; coverage: number }> = [];

  for (let i = 0; i < samplesCount; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / (samplesCount - 1);
    const theta = (deg * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    const rMin = shape === "squircle" ? arcRadiusAt(radiusDev, theta, "squircle") : radiusDev;
    const rMax = shape === "round" ? radiusDev : arcRadiusAt(radiusDev, theta, "squircle");
    const scanStart = Math.max(0, Math.floor(rMin - radialIn));
    const scanEnd = Math.ceil(rMax + radialOut);

    // Sample local exterior right outside this ray's arc so a soft drop shadow outside the border does not fake a border stroke.
    const extProbeDist = rMax + Math.max(3, Math.ceil(3 * scale));
    const localOut = rgbAt(image, toImageX(frame, extProbeDist * cos), toImageY(frame, extProbeDist * sin)) ?? cOutLocal;

    let peakCoverage = 0;
    for (let r = scanStart; r <= scanEnd; r++) {
      const u = r * cos;
      const v = r * sin;
      if (u > radiusDev + radialOut || v > radiusDev + radialOut) continue;
      const px = rgbAt(image, toImageX(frame, u), toImageY(frame, v));
      if (!px) continue;
      const dev = segmentDeviation(px, cIn, localOut);
      const proj = (dev.vec[0] * refVec[0] + dev.vec[1] * refVec[1] + dev.vec[2] * refVec[2]) / refLen2;
      if (proj > peakCoverage) peakCoverage = proj;
    }
    coverages.push({ deg, coverage: peakCoverage });
  }

  // Find longest contiguous angular gap below `minArcCoverageRatio` and total missing arc share.
  let bestGapCount = 0;
  let bestGapStart = 0;
  let bestGapEnd = 0;
  let missingCount = 0;
  let curStart = -1;

  for (let i = 0; i < coverages.length; i++) {
    const missing = coverages[i]!.coverage < options.minArcCoverageRatio;
    if (missing) {
      missingCount++;
      if (curStart === -1) curStart = i;
      const run = i - curStart + 1;
      if (run > bestGapCount) {
        bestGapCount = run;
        bestGapStart = coverages[curStart]!.deg;
        bestGapEnd = coverages[i]!.deg;
      }
    } else {
      curStart = -1;
    }
  }

  const missingArcFraction = missingCount / coverages.length;
  const maxGapFraction = bestGapCount / coverages.length;
  const maxGapDeg = bestGapCount > 0 ? bestGapEnd - bestGapStart + (endDeg - startDeg) / (samplesCount - 1) : 0;
  const minArcCoverage = Math.min(...coverages.map((entry) => entry.coverage));
  const meanArcCoverage = coverages.reduce((sum, entry) => sum + entry.coverage, 0) / coverages.length;

  const isBroken = maxGapFraction >= options.minMissingArcFraction || missingArcFraction >= options.minMissingArcFraction * 1.5;

  return {
    horizontalBorderInk: round2(horiz.ink),
    verticalBorderInk: round2(vert.ink),
    measured: true,
    ...(isBroken
      ? {
          finding: {
            measure: "cornerBorderGap",
            target: target.id,
            corner: frame.corner,
            zone: "arc",
            measurements: {
              missingArcFraction: round2(missingArcFraction),
              maxGapFraction: round2(maxGapFraction),
              maxGapDeg: round2(maxGapDeg),
              gapStartDeg: round2(bestGapStart),
              gapEndDeg: round2(bestGapEnd),
              minArcCoverage: round2(minArcCoverage),
              meanArcCoverage: round2(meanArcCoverage),
              horizontalBorderInk: round2(horiz.ink),
              verticalBorderInk: round2(vert.ink),
              scale,
            },
          },
        }
      : {}),
  };
}

/**
 * Measures pixel-level continuity of rounded corners on a rendered RGBA image:
 * - `cornerShadowCutoff`: per-axis straight horizontal or vertical shadow discontinuity cliffs around or inside rounded corners,
 *   distinguished from smooth Gaussian shadows via convexity/kink violation and straight-line coherence.
 * - `cornerBorderGap`: rounded border strokes visible on both adjacent straight edges that drop out along the corner arc.
 *
 * Positive visibility and missing-data controls ensure a measure with no visible ink, missing image data, or invalid geometry
 * is omitted from `measures` and explained in `unmeasured`, never silently reported as `0`.
 */
export function measureCornerContinuity(
  image: Pixels | null | undefined,
  targets: readonly CornerContinuityTarget[],
  userOptions: CornerContinuityOptions = {},
): CornerContinuityResult {
  const options: ResolvedOptions = {
    minRadiusPx: userOptions.minRadiusPx ?? DEFAULTS.minRadiusPx,
    minShadowVisibility: userOptions.minShadowVisibility ?? DEFAULTS.minShadowVisibility,
    minBorderVisibility: userOptions.minBorderVisibility ?? DEFAULTS.minBorderVisibility,
    minCutoffStep: userOptions.minCutoffStep ?? DEFAULTS.minCutoffStep,
    minRelativeDrop: userOptions.minRelativeDrop ?? DEFAULTS.minRelativeDrop,
    minKinkRatio: userOptions.minKinkRatio ?? DEFAULTS.minKinkRatio,
    minMissingArcFraction: userOptions.minMissingArcFraction ?? DEFAULTS.minMissingArcFraction,
    minArcCoverageRatio: userOptions.minArcCoverageRatio ?? DEFAULTS.minArcCoverageRatio,
    requireAllCorners: userOptions.requireAllCorners ?? DEFAULTS.requireAllCorners,
    minOuterMarginPx: userOptions.minOuterMarginPx,
    maxBackdropSpread: userOptions.maxBackdropSpread ?? DEFAULTS.maxBackdropSpread,
    backdrop: userOptions.backdrop,
  };

  const findings: CornerContinuityFinding[] = [];
  const visibility: CornerVisibility[] = [];
  const skipped: CornerContinuitySkipped[] = [];
  const measuredCorners: Record<CornerContinuityMeasure, number> = {
    cornerShadowCutoff: 0,
    cornerBorderGap: 0,
  };
  const emptyCompleteness = (reason?: string): CornerContinuityMeasureCompleteness => {
    const entries: CornerContinuityTargetCoverage[] = (targets ?? []).map((target) => ({
      target: target.id,
      measuredCorners: 0,
      requestedCorners: (target.corners ?? ALL_CORNERS).length,
      status: "unmeasured",
      ...(reason ? { reason } : {}),
    }));
    return {
      complete: false,
      requestedTargets: entries.length,
      measuredTargets: 0,
      unmeasuredTargets: entries.length,
      intentionallySkippedTargets: 0,
      unmeasuredTargetIds: entries.map((entry) => entry.target),
      targets: entries,
    };
  };

  if (
    !image ||
    !Number.isFinite(image.width) ||
    !Number.isFinite(image.height) ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.data.length < image.width * image.height * 4
  ) {
    const reason = "invalid or truncated pixel buffer";
    return {
      measures: {},
      unmeasured: { cornerShadowCutoff: reason, cornerBorderGap: reason },
      findings,
      visibility,
      measuredCorners,
      completeness: { cornerShadowCutoff: emptyCompleteness(reason), cornerBorderGap: emptyCompleteness(reason) },
      skipped,
    };
  }

  if (
    options.backdrop &&
    (options.backdrop.width !== image.width ||
      options.backdrop.height !== image.height ||
      options.backdrop.data.length < options.backdrop.width * options.backdrop.height * 4)
  ) {
    const reason = "backdrop pixel buffer dimensions do not match image";
    return {
      measures: {},
      unmeasured: { cornerShadowCutoff: reason, cornerBorderGap: reason },
      findings,
      visibility,
      measuredCorners,
      completeness: { cornerShadowCutoff: emptyCompleteness(reason), cornerBorderGap: emptyCompleteness(reason) },
      skipped,
    };
  }

  if (!targets || targets.length === 0) {
    const reason = "no targets provided";
    return {
      measures: {},
      unmeasured: { cornerShadowCutoff: reason, cornerBorderGap: reason },
      findings,
      visibility,
      measuredCorners,
      completeness: { cornerShadowCutoff: emptyCompleteness(), cornerBorderGap: emptyCompleteness() },
      skipped,
    };
  }

  const coverageRecords: Record<CornerContinuityMeasure, CornerContinuityTargetCoverage[]> = {
    cornerShadowCutoff: [],
    cornerBorderGap: [],
  };
  let anyEnabledShadow = false;
  let anyEnabledBorder = false;

  for (const target of targets) {
    const checkShadow = target.checks?.shadow ?? true;
    const checkBorder = target.checks?.border ?? true;
    const isOptional = target.coverage === "optional";
    const chosenCorners = target.corners ?? ALL_CORNERS;
    const requireAll = target.requireAllCorners ?? options.requireAllCorners;
    const neededCorners = chosenCorners.length === 0 ? 1 : requireAll ? chosenCorners.length : 1;

    if (checkShadow) anyEnabledShadow = true;
    else {
      coverageRecords.cornerShadowCutoff.push({
        target: target.id,
        measuredCorners: 0,
        requestedCorners: 0,
        status: "intentionally-skipped",
        reason: "disabled via target.checks.shadow = false",
      });
    }
    if (checkBorder) anyEnabledBorder = true;
    else {
      coverageRecords.cornerBorderGap.push({
        target: target.id,
        measuredCorners: 0,
        requestedCorners: 0,
        status: "intentionally-skipped",
        reason: "disabled via target.checks.border = false",
      });
    }

    const scale = target.scale ?? 1;
    const { box } = target;
    // Hard geometry/bounds errors always mark enabled checks as unmeasured, even for optional targets.
    if (
      !Number.isFinite(scale) ||
      scale <= 0 ||
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y) ||
      !Number.isFinite(box.width) ||
      !Number.isFinite(box.height) ||
      box.width < 12 ||
      box.height < 12
    ) {
      const reason = "target box or scale is invalid or too small";
      if (checkShadow) {
        skipped.push({ target: target.id, corner: "all", measure: "cornerShadowCutoff", reason });
        coverageRecords.cornerShadowCutoff.push({ target: target.id, measuredCorners: 0, requestedCorners: chosenCorners.length, status: "unmeasured", reason });
      }
      if (checkBorder) {
        skipped.push({ target: target.id, corner: "all", measure: "cornerBorderGap", reason });
        coverageRecords.cornerBorderGap.push({ target: target.id, measuredCorners: 0, requestedCorners: chosenCorners.length, status: "unmeasured", reason });
      }
      continue;
    }

    const bx = box.x * scale;
    const by = box.y * scale;
    const bw = box.width * scale;
    const bh = box.height * scale;
    if (bx < 0 || by < 0 || bx + bw > image.width || by + bh > image.height) {
      const reason = "target box extends outside image bounds";
      if (checkShadow) {
        skipped.push({ target: target.id, corner: "all", measure: "cornerShadowCutoff", reason });
        coverageRecords.cornerShadowCutoff.push({ target: target.id, measuredCorners: 0, requestedCorners: chosenCorners.length, status: "unmeasured", reason });
      }
      if (checkBorder) {
        skipped.push({ target: target.id, corner: "all", measure: "cornerBorderGap", reason });
        coverageRecords.cornerBorderGap.push({ target: target.id, measuredCorners: 0, requestedCorners: chosenCorners.length, status: "unmeasured", reason });
      }
      continue;
    }

    const radii = resolveRadii(target.radii, box);
    let targetShadowMeasured = 0;
    let targetBorderMeasured = 0;
    let firstShadowSkip: string | undefined;
    let firstBorderSkip: string | undefined;

    for (const corner of chosenCorners) {
      const radiusCss = radii[corner];
      if (radiusCss < options.minRadiusPx) {
        const reason = `corner radius ${round2(radiusCss)}px is below minimum ${options.minRadiusPx}px`;
        if (checkShadow) {
          skipped.push({ target: target.id, corner, measure: "cornerShadowCutoff", reason });
          firstShadowSkip ??= reason;
        }
        if (checkBorder) {
          skipped.push({ target: target.id, corner, measure: "cornerBorderGap", reason });
          firstBorderSkip ??= reason;
        }
        continue;
      }

      const frame = cornerFrame(target, corner, radiusCss);
      const borderHintDev = (target.borderWidthPx ?? 2) * scale;
      const { cIn, cOutLocal } = sampleCornerSurfaces(image, frame, borderHintDev);

      let outerShadowDelta = 0;
      let innerShadowDelta = 0;
      let horizontalBorderInk = 0;
      let verticalBorderInk = 0;

      if (checkShadow) {
        const shadow = inspectCornerShadow(image, target, frame, cIn, options);
        outerShadowDelta = shadow.outerShadowDelta;
        innerShadowDelta = shadow.innerShadowDelta;
        if (shadow.measured) {
          measuredCorners.cornerShadowCutoff++;
          targetShadowMeasured++;
          findings.push(...shadow.findings);
        } else {
          const reason = shadow.reason ?? "unmeasured";
          skipped.push({ target: target.id, corner, measure: "cornerShadowCutoff", reason });
          firstShadowSkip ??= reason;
        }
      }

      if (checkBorder) {
        const border = inspectCornerBorderArc(image, target, frame, cIn, cOutLocal, options);
        horizontalBorderInk = border.horizontalBorderInk;
        verticalBorderInk = border.verticalBorderInk;
        if (border.measured) {
          measuredCorners.cornerBorderGap++;
          targetBorderMeasured++;
          if (border.finding) findings.push(border.finding);
        } else {
          const reason = border.reason ?? "unmeasured";
          skipped.push({ target: target.id, corner, measure: "cornerBorderGap", reason });
          firstBorderSkip ??= reason;
        }
      }

      visibility.push({
        target: target.id,
        corner,
        outerShadowDelta,
        innerShadowDelta,
        horizontalBorderInk,
        verticalBorderInk,
      });
    }

    const recordCoverage = (measure: CornerContinuityMeasure, count: number, firstSkip: string | undefined) => {
      if (count >= neededCorners) {
        coverageRecords[measure].push({
          target: target.id,
          measuredCorners: count,
          requestedCorners: chosenCorners.length,
          status: "measured",
        });
      } else if (isOptional && count === 0) {
        coverageRecords[measure].push({
          target: target.id,
          measuredCorners: 0,
          requestedCorners: chosenCorners.length,
          status: "intentionally-skipped",
          reason: firstSkip ?? "no visible ink on optional target",
        });
      } else {
        const reason =
          count > 0 && requireAll
            ? `only ${count} of ${chosenCorners.length} requested corners measured (${firstSkip ?? "unmeasured"})`
            : (firstSkip ?? "no corners could be measured");
        coverageRecords[measure].push({
          target: target.id,
          measuredCorners: count,
          requestedCorners: chosenCorners.length,
          status: "unmeasured",
          reason,
        });
      }
    };

    if (checkShadow) recordCoverage("cornerShadowCutoff", targetShadowMeasured, firstShadowSkip);
    if (checkBorder) recordCoverage("cornerBorderGap", targetBorderMeasured, firstBorderSkip);
  }

  const summarizeCompleteness = (measure: CornerContinuityMeasure): CornerContinuityMeasureCompleteness => {
    const list = coverageRecords[measure];
    const measuredTargets = list.filter((entry) => entry.status === "measured").length;
    const unmeasuredList = list.filter((entry) => entry.status === "unmeasured");
    const intentionallySkippedTargets = list.filter((entry) => entry.status === "intentionally-skipped").length;
    const requestedTargets = measuredTargets + unmeasuredList.length;
    return {
      complete: requestedTargets > 0 && unmeasuredList.length === 0,
      requestedTargets,
      measuredTargets,
      unmeasuredTargets: unmeasuredList.length,
      intentionallySkippedTargets,
      unmeasuredTargetIds: unmeasuredList.map((entry) => entry.target),
      targets: list,
    };
  };

  const completeness: Record<CornerContinuityMeasure, CornerContinuityMeasureCompleteness> = {
    cornerShadowCutoff: summarizeCompleteness("cornerShadowCutoff"),
    cornerBorderGap: summarizeCompleteness("cornerBorderGap"),
  };

  const measures: Partial<Record<CornerContinuityMeasure, number>> = {};
  const unmeasured: Partial<Record<CornerContinuityMeasure, string>> = {};

  const finalize = (measure: CornerContinuityMeasure, anyEnabled: boolean) => {
    if (!anyEnabled) return;
    const comp = completeness[measure];
    const findingCount = findings.filter((item) => item.measure === measure).length;

    if (comp.complete) {
      measures[measure] = findingCount;
      return;
    }

    const gaps = comp.targets.filter((entry) => entry.status === "unmeasured");
    const gapReason =
      gaps.length === 0
        ? (comp.targets.find((entry) => entry.reason)?.reason ?? "no corners could be measured")
        : comp.measuredTargets === 0 && gaps.length === 1
          ? (gaps[0]!.reason ?? "no corners could be measured")
          : `${gaps.length} of ${comp.requestedTargets} requested targets unmeasured (${gaps
              .map((entry) => `${entry.target}: ${entry.reason ?? "unmeasured"}`)
              .join("; ")})`;

    unmeasured[measure] = gapReason;
    // Preserve real positive findings alongside completeness gaps, while withholding clean `0` whenever any requested target went unmeasured.
    if (findingCount > 0) {
      measures[measure] = findingCount;
    }
  };

  finalize("cornerShadowCutoff", anyEnabledShadow);
  finalize("cornerBorderGap", anyEnabledBorder);

  return { measures, unmeasured, findings, visibility, measuredCorners, completeness, skipped };
}

/**
 * Collects {@link CornerContinuityTarget} descriptors from rendered DOM elements in a browser document.
 * Designed to run inside `page.evaluate(...)` or browser tests and feed straight into {@link measureCornerContinuity}.
 */
export function collectCornerContinuityTargets(
  root: ParentNode = document,
  selector = "[data-ouro]",
  options: {
    minRadiusPx?: number | undefined;
    shadowZone?: ShadowZone | undefined;
    marginPx?: number | undefined;
    coverage?: TargetCoveragePolicy | undefined;
  } = {},
): CornerContinuityTarget[] {
  const minRadius = options.minRadiusPx ?? DEFAULTS.minRadiusPx;
  const scale = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
  const targets: CornerContinuityTarget[] = [];
  let index = 0;

  for (const element of root.querySelectorAll(selector)) {
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) continue;

    const parseRadius = (prop: string) => {
      const value = style.getPropertyValue(prop).trim();
      if (value.endsWith("%")) return (Number.parseFloat(value) / 100) * Math.min(rect.width, rect.height);
      return Number.parseFloat(value) || 0;
    };
    const radii: CornerRadii = {
      tl: parseRadius("border-top-left-radius"),
      tr: parseRadius("border-top-right-radius"),
      br: parseRadius("border-bottom-right-radius"),
      bl: parseRadius("border-bottom-left-radius"),
    };
    if (Math.max(radii.tl, radii.tr, radii.br, radii.bl) < minRadius) continue;

    const borderWidths = ["top", "right", "bottom", "left"].map((side) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0);
    const maxBorderWidth = Math.max(...borderWidths);
    const cornerShape = style.getPropertyValue("corner-top-left-shape") || style.getPropertyValue("--corner-shape");
    const shape: CornerShapeKind = /squircle|superellipse/.test(cornerShape) ? "squircle" : "round";
    const id = element.id
      ? `${element.tagName.toLowerCase()}#${element.id}`
      : `${element.tagName.toLowerCase()}${element.getAttribute("data-ouro") ? `[data-ouro=${JSON.stringify(element.getAttribute("data-ouro"))}]` : ""}:${index++}`;

    targets.push({
      id,
      box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      radii,
      scale,
      shape,
      ...(options.shadowZone ? { shadowZone: options.shadowZone } : {}),
      ...(options.marginPx !== undefined ? { marginPx: options.marginPx } : {}),
      ...(options.coverage ? { coverage: options.coverage } : {}),
      ...(maxBorderWidth > 0 ? { borderWidthPx: maxBorderWidth } : {}),
    });
  }

  return targets;
}

/**
 * Strips blurred or offset elevation shadow layers (`x !== 0 || y !== 0 || blur !== 0`) from a computed CSS
 * `box-shadow` string while preserving zero-blur hairline spread rings (`0px 0px 0px Npx`, such as Tailwind's
 * `ring-1`). Returns `"none"` when no hairline ring layers remain.
 *
 * Use this when capturing a same-scene `backdrop` screenshot for {@link measureCornerContinuity} so crisp
 * `box-shadow` rings stay identical between `image` and `backdrop` and only real elevation shadows appear in
 * `|image - backdrop|`.
 */
export function suppressElevationShadows(boxShadow: string): string {
  const trimmed = boxShadow.trim();
  if (trimmed === "" || trimmed === "none") return "none";

  // Split comma-separated shadow layers without splitting inside color functions like rgba(...) or oklch(...).
  const layers: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      const part = trimmed.slice(start, i).trim();
      if (part) layers.push(part);
      start = i + 1;
    }
  }
  const tail = trimmed.slice(start).trim();
  if (tail) layers.push(tail);

  const kept: string[] = [];
  for (const layer of layers) {
    // Strip parenthesized color functions and named color/keyword tokens so only the 2..4 CSS length values remain.
    let withoutParens = "";
    let d = 0;
    for (let i = 0; i < layer.length; i++) {
      const ch = layer[i];
      if (ch === "(") d++;
      else if (ch === ")") d = Math.max(0, d - 1);
      else if (d === 0) withoutParens += ch;
    }
    const tokens = withoutParens
      .split(/\s+/)
      .filter((token) => /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?$/.test(token));
    if (tokens.length < 2) continue;
    const x = Number.parseFloat(tokens[0]!) || 0;
    const y = Number.parseFloat(tokens[1]!) || 0;
    const blur = tokens.length >= 3 ? Number.parseFloat(tokens[2]!) || 0 : 0;
    if (x === 0 && y === 0 && blur === 0) kept.push(layer);
  }

  return kept.length > 0 ? kept.join(", ") : "none";
}

