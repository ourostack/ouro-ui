/** Raw RGBA pixel buffer (4 bytes per pixel, row-major). */
export interface Pixels {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Bounding box in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type FrameStripMeasure = "frameStripAspectMismatches" | "frameStripFrameBleeds";

/** One vertical frame-strip playback viewport observation collected from DOM or synthetic fixtures. */
export interface FrameStripSample {
  /** Structural identifier for reports (never page text). */
  id: string;
  /** Painted playback viewport box in CSS pixels. */
  viewport: Box;
  /** Natural dimensions of the full vertical strip image/sheet in pixels. */
  stripNatural: { width: number; height: number };
  /**
   * Rendered box of the strip inside the viewport in CSS pixels (for an `<img>` or inner strip element).
   * Omit when providing `offsetY` + `renderedFrameSize` directly (such as CSS `background-image` strips).
   */
  stripRendered?: Box | undefined;
  /**
   * Rendered dimensions of one single frame inside the viewport in CSS pixels, when not derived from `stripRendered`.
   */
  renderedFrameSize?: { width: number; height: number } | undefined;
  /**
   * Vertical scroll/step offset into the strip in CSS pixels (`>= 0`, where frame `k` sits at `k * frameHeight`).
   * Derived automatically from `viewport.y - stripRendered.y` when `stripRendered` is provided.
   */
  offsetY?: number | undefined;
  /** Optional explicit frame count; inferred as `round(naturalHeight / (naturalWidth / expectedFrameAspect))` when omitted. */
  frameCount?: number | undefined;
  /** Expected width/height aspect ratio of a single frame. Defaults to `1` (square frames). */
  expectedFrameAspect?: number | undefined;
  /** Whether the strip resource is loaded and ready (`img.complete && naturalWidth > 0`). Defaults to `true`. */
  loaded?: boolean | undefined;
  /** Whether the playback viewport is visibly painted on screen. Defaults to `true`. */
  visible?: boolean | undefined;
  /** Optional CSS `object-fit` value on a direct `<img>` viewport, used to detect full-strip squish. */
  objectFit?: string | undefined;
}

/** Tuning thresholds for {@link judgeFrameStripViewports}. */
export interface FrameStripOptions {
  /** Maximum tolerated relative aspect ratio drift from `expectedFrameAspect` (e.g. `0.04` = 4%). Defaults to `0.04`. */
  maxAspectDrift?: number | undefined;
  /** Maximum tolerated CSS px mismatch between rendered frame dimensions and viewport dimensions. Defaults to `1.5`. */
  maxDimensionDeltaPx?: number | undefined;
  /** Maximum tolerated CSS px offset from a whole-frame step boundary (`k * frameHeight`). Defaults to `1.0`. */
  maxStepOffsetPx?: number | undefined;
  /** Maximum tolerated relative error when inferring integer frame count from natural strip dimensions. Defaults to `0.05`. */
  maxNaturalFrameRatioError?: number | undefined;
}

/** One detected playback-viewport aspect or frame-bleed finding. */
export interface FrameStripFinding {
  measure: FrameStripMeasure;
  target: string;
  /** Specific defect sub-kind for deterministic diagnosis. */
  kind: "rectangular-viewport" | "multi-frame-exposed" | "frame-scale-mismatch" | "seam-misaligned";
  measurements: Record<string, number>;
}

/** Diagnostic record for a sample that could not be judged. */
export interface FrameStripSkipped {
  target: string;
  reason: string;
}

/** Full result returned by {@link judgeFrameStripViewports} and {@link measureFrameStripViewports}. */
export interface FrameStripResult {
  /** Per-measure finding counts; omitted when no valid vertical strip was measured (never silent `0`). */
  measures: Partial<Record<FrameStripMeasure, number>>;
  /** Explanation when a measure could not be judged. */
  unmeasured: Partial<Record<FrameStripMeasure, string>>;
  findings: FrameStripFinding[];
  measuredStrips: number;
  skipped: FrameStripSkipped[];
}

type ResolvedOptions = { [K in keyof FrameStripOptions]-?: NonNullable<FrameStripOptions[K]> };

const DEFAULTS: ResolvedOptions = {
  maxAspectDrift: 0.04,
  maxDimensionDeltaPx: 1.5,
  maxStepOffsetPx: 1.0,
  maxNaturalFrameRatioError: 0.05,
};

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const round2 = (value: number) => Math.round(value * 100) / 100;

function inferFrameCount(
  naturalWidth: number,
  naturalHeight: number,
  expectedAspect: number,
  explicitCount: number | undefined,
  maxError: number,
): { count: number } | { error: string } {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    return { error: "strip natural dimensions are missing or non-positive" };
  }
  if (explicitCount !== undefined) {
    if (!Number.isInteger(explicitCount) || explicitCount < 2) {
      return { error: `explicit frameCount ${explicitCount} must be an integer >= 2` };
    }
    return { count: explicitCount };
  }
  const singleFrameHeight = naturalWidth / expectedAspect;
  const rawCount = naturalHeight / singleFrameHeight;
  const rounded = Math.round(rawCount);
  if (rounded < 2) {
    return { error: `natural height/width ratio ${round2(rawCount)} is not a multi-frame vertical strip` };
  }
  const relError = Math.abs(rawCount - rounded) / rounded;
  if (relError > maxError) {
    return { error: `natural ratio ${round3(rawCount)} does not match an integer vertical strip of frames` };
  }
  return { count: rounded };
}

/**
 * Judges vertical square-frame strip playback viewports for:
 * - `frameStripAspectMismatches`: a non-square / rectangular playback viewport rendering a square-frame vertical strip.
 * - `frameStripFrameBleeds`: adjacent-frame bleed, multi-frame exposure (`framesVisible > 1`), scale mismatch, or
 *   misaligned frame step straddling an inter-frame seam.
 *
 * Missing-data and positive-visibility controls ensure unloaded images, hidden viewports, or non-strip elements are
 * reported in `unmeasured` rather than silently returning `0`.
 */
export function judgeFrameStripViewports(
  samples: readonly FrameStripSample[],
  userOptions: FrameStripOptions = {},
): FrameStripResult {
  const options: ResolvedOptions = {
    maxAspectDrift: userOptions.maxAspectDrift ?? DEFAULTS.maxAspectDrift,
    maxDimensionDeltaPx: userOptions.maxDimensionDeltaPx ?? DEFAULTS.maxDimensionDeltaPx,
    maxStepOffsetPx: userOptions.maxStepOffsetPx ?? DEFAULTS.maxStepOffsetPx,
    maxNaturalFrameRatioError: userOptions.maxNaturalFrameRatioError ?? DEFAULTS.maxNaturalFrameRatioError,
  };

  const findings: FrameStripFinding[] = [];
  const skipped: FrameStripSkipped[] = [];
  let measuredStrips = 0;

  if (!samples || samples.length === 0) {
    const reason = "no vertical frame-strip samples provided";
    return {
      measures: {},
      unmeasured: { frameStripAspectMismatches: reason, frameStripFrameBleeds: reason },
      findings,
      measuredStrips,
      skipped,
    };
  }

  for (const sample of samples) {
    if (sample.loaded === false) {
      skipped.push({ target: sample.id, reason: "strip resource is not loaded" });
      continue;
    }
    if (sample.visible === false) {
      skipped.push({ target: sample.id, reason: "playback viewport is not visible" });
      continue;
    }
    const { viewport, stripNatural } = sample;
    if (
      !Number.isFinite(viewport.width) ||
      !Number.isFinite(viewport.height) ||
      viewport.width <= 0 ||
      viewport.height <= 0
    ) {
      skipped.push({ target: sample.id, reason: "playback viewport has non-positive dimensions" });
      continue;
    }

    const expectedAspect = sample.expectedFrameAspect ?? 1;
    const inferred = inferFrameCount(
      stripNatural.width,
      stripNatural.height,
      expectedAspect,
      sample.frameCount,
      options.maxNaturalFrameRatioError,
    );
    if ("error" in inferred) {
      skipped.push({ target: sample.id, reason: inferred.error });
      continue;
    }

    const frameCount = inferred.count;
    measuredStrips++;

    // 1. Viewport aspect ratio check: a vertical strip of square frames belongs in a square playback viewport.
    const viewportAspect = viewport.width / viewport.height;
    const aspectDrift = Math.abs(viewportAspect - expectedAspect) / expectedAspect;
    const expectedHeightForWidth = viewport.width / expectedAspect;
    const dimDeltaPx = Math.abs(viewport.height - expectedHeightForWidth);
    if (aspectDrift > options.maxAspectDrift && dimDeltaPx > options.maxDimensionDeltaPx) {
      findings.push({
        measure: "frameStripAspectMismatches",
        target: sample.id,
        kind: "rectangular-viewport",
        measurements: {
          viewportWidthPx: round2(viewport.width),
          viewportHeightPx: round2(viewport.height),
          viewportAspect: round3(viewportAspect),
          expectedFrameAspect: round3(expectedAspect),
          aspectDrift: round3(aspectDrift),
          dimensionDeltaPx: round2(dimDeltaPx),
          frameCount,
        },
      });
    }

    // 2. Frame bleed, scale mismatch, and seam alignment check.
    let frameWidth: number | null = null;
    let frameHeight: number | null = null;
    let offsetY: number | null = sample.offsetY ?? null;

    if (sample.renderedFrameSize) {
      frameWidth = sample.renderedFrameSize.width;
      frameHeight = sample.renderedFrameSize.height;
    } else if (sample.stripRendered) {
      frameWidth = sample.stripRendered.width;
      frameHeight = sample.stripRendered.height / frameCount;
      if (offsetY === null) offsetY = viewport.y - sample.stripRendered.y;
    }

    if (frameWidth !== null && frameHeight !== null && frameWidth > 0 && frameHeight > 0) {
      const framesVisibleY = viewport.height / frameHeight;
      const heightMismatchPx = Math.abs(viewport.height - frameHeight);
      const widthMismatchPx = Math.abs(viewport.width - frameWidth);
      const heightTol = Math.max(options.maxDimensionDeltaPx, frameHeight * options.maxAspectDrift);
      const widthTol = Math.max(options.maxDimensionDeltaPx, frameWidth * options.maxAspectDrift);

      if (framesVisibleY > 1 + options.maxAspectDrift && viewport.height - frameHeight > options.maxDimensionDeltaPx) {
        findings.push({
          measure: "frameStripFrameBleeds",
          target: sample.id,
          kind: "multi-frame-exposed",
          measurements: {
            framesVisibleY: round3(framesVisibleY),
            viewportHeightPx: round2(viewport.height),
            renderedFrameHeightPx: round2(frameHeight),
            frameCount,
          },
        });
      } else if (heightMismatchPx > heightTol || widthMismatchPx > widthTol) {
        findings.push({
          measure: "frameStripFrameBleeds",
          target: sample.id,
          kind: "frame-scale-mismatch",
          measurements: {
            viewportWidthPx: round2(viewport.width),
            viewportHeightPx: round2(viewport.height),
            renderedFrameWidthPx: round2(frameWidth),
            renderedFrameHeightPx: round2(frameHeight),
            widthMismatchPx: round2(widthMismatchPx),
            heightMismatchPx: round2(heightMismatchPx),
            frameCount,
          },
        });
      }

      if (offsetY !== null && Number.isFinite(offsetY)) {
        const nearestFrame = Math.max(0, Math.min(frameCount - 1, Math.round(offsetY / frameHeight)));
        const expectedOffset = nearestFrame * frameHeight;
        const seamOffsetPx = Math.abs(offsetY - expectedOffset);
        if (seamOffsetPx > options.maxStepOffsetPx) {
          findings.push({
            measure: "frameStripFrameBleeds",
            target: sample.id,
            kind: "seam-misaligned",
            measurements: {
              offsetYPx: round2(offsetY),
              expectedOffsetYPx: round2(expectedOffset),
              seamOffsetPx: round2(seamOffsetPx),
              renderedFrameHeightPx: round2(frameHeight),
              nearestFrame,
              frameCount,
            },
          });
        }
      }
    }
  }

  if (measuredStrips === 0) {
    const reason = skipped[0]?.reason ?? "no valid vertical frame strips found";
    return {
      measures: {},
      unmeasured: { frameStripAspectMismatches: reason, frameStripFrameBleeds: reason },
      findings,
      measuredStrips,
      skipped,
    };
  }

  return {
    measures: {
      frameStripAspectMismatches: findings.filter((f) => f.measure === "frameStripAspectMismatches").length,
      frameStripFrameBleeds: findings.filter((f) => f.measure === "frameStripFrameBleeds").length,
    },
    unmeasured: {},
    findings,
    measuredStrips,
    skipped,
  };
}

function isElementVisible(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0) return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function describeNode(element: Element, index: number): string {
  if (element.id) return `${element.tagName.toLowerCase()}#${element.id}`;
  const mark = element.getAttribute("data-ouro") ?? element.getAttribute("data-slot");
  return `${element.tagName.toLowerCase()}${mark ? `[${mark}]` : ""}:${index}`;
}

function parseLengthPx(value: string, referencePx: number): number | null {
  const trimmed = value.trim();
  if (trimmed.endsWith("px")) return Number.parseFloat(trimmed);
  if (trimmed.endsWith("%")) return (Number.parseFloat(trimmed) / 100) * referencePx;
  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
}

// Finds the nearest clipping ancestor that acts as the playback viewport for an `<img>` strip.
function findClippingViewport(img: HTMLImageElement): Element {
  for (let node = img.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(hidden|clip)/.test(style.overflowY) || /(hidden|clip)/.test(style.overflowX) || style.clipPath !== "none") {
      return node;
    }
  }
  return img;
}

/**
 * Collects {@link FrameStripSample} entries from a live DOM subtree:
 * - `<img>` vertical multi-frame strips inside a clipping playback viewport (or rendered directly).
 * - Elements marked `[data-ouro-frame-strip]` (including CSS `background-image` sprite viewports with
 *   `data-frame-count`, `data-natural-width`, `data-natural-height`).
 */
export function collectFrameStripSamples(
  root: ParentNode = document,
  options: { selector?: string | undefined } = {},
): FrameStripSample[] {
  const samples: FrameStripSample[] = [];
  const seen = new Set<Element>();
  let index = 0;

  const imgSelector = options.selector ?? "img, [data-ouro-frame-strip]";
  for (const element of root.querySelectorAll(imgSelector)) {
    if (seen.has(element)) continue;
    seen.add(element);

    if (element instanceof HTMLImageElement) {
      const explicitCountAttr = element.getAttribute("data-frame-count") ?? element.parentElement?.getAttribute("data-frame-count");
      const explicitCount = explicitCountAttr ? Number.parseInt(explicitCountAttr, 10) : undefined;
      const loaded = element.complete && element.naturalWidth > 0 && element.naturalHeight > 0;
      const viewportEl = findClippingViewport(element);
      const visible = isElementVisible(viewportEl) && isElementVisible(element);

      // Ignore ordinary single-frame images unless explicitly marked as a frame strip.
      if (loaded && explicitCount === undefined && !element.hasAttribute("data-ouro-frame-strip")) {
        const ratio = element.naturalHeight / element.naturalWidth;
        const rounded = Math.round(ratio);
        if (rounded < 2 || Math.abs(ratio - rounded) / rounded > 0.05) continue;
      }

      const vpRect = viewportEl.getBoundingClientRect();
      const imgRect = element.getBoundingClientRect();
      const imgStyle = getComputedStyle(element);

      samples.push({
        id: describeNode(viewportEl === element ? element : viewportEl, index++),
        viewport: { x: vpRect.x, y: vpRect.y, width: vpRect.width, height: vpRect.height },
        stripNatural: { width: element.naturalWidth, height: element.naturalHeight },
        stripRendered: { x: imgRect.x, y: imgRect.y, width: imgRect.width, height: imgRect.height },
        loaded,
        visible,
        objectFit: imgStyle.objectFit,
        ...(explicitCount !== undefined ? { frameCount: explicitCount } : {}),
      });
      continue;
    }

    if (element.hasAttribute("data-ouro-frame-strip")) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const count = Number.parseInt(element.getAttribute("data-frame-count") ?? "", 10);
      const natW = Number.parseFloat(element.getAttribute("data-natural-width") ?? "");
      const natH = Number.parseFloat(element.getAttribute("data-natural-height") ?? "");
      const bgSizeParts = style.backgroundSize.split(/\s+/);
      const bgW = parseLengthPx(bgSizeParts[0] ?? "", rect.width);
      const bgH = parseLengthPx(bgSizeParts[1] ?? "", rect.height);
      const bgPosY = parseLengthPx(style.backgroundPositionY, rect.height);
      const inferredCount = Number.isInteger(count) && count >= 2 ? count : undefined;
      const renderedFrameSize =
        bgW !== null && bgH !== null && inferredCount
          ? { width: bgW, height: bgH / inferredCount }
          : undefined;

      samples.push({
        id: describeNode(element, index++),
        viewport: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        stripNatural: {
          width: Number.isFinite(natW) ? natW : 0,
          height: Number.isFinite(natH) ? natH : 0,
        },
        ...(renderedFrameSize ? { renderedFrameSize } : {}),
        ...(bgPosY !== null ? { offsetY: Math.abs(bgPosY) } : {}),
        ...(inferredCount !== undefined ? { frameCount: inferredCount } : {}),
        loaded: style.backgroundImage !== "none" || (Number.isFinite(natW) && natW > 0),
        visible: isElementVisible(element),
      });
    }
  }

  return samples;
}

/** One-call DOM measurement helper: collects vertical frame-strip samples in `root` and judges them. */
export function measureFrameStripViewports(
  root: ParentNode = document,
  options: FrameStripOptions & { selector?: string | undefined } = {},
): FrameStripResult {
  const samples = collectFrameStripSamples(root, { selector: options.selector });
  return judgeFrameStripViewports(samples, options);
}

/**
 * Pixel-level positive visibility check on a rendered playback viewport crop: returns the max channel range painted
 * inside `viewport` (confirming the frame strip actually painted visible pixels rather than a blank/transparent box).
 */
export function viewportPaintedContrast(image: Pixels, viewport: Box, scale = 1): number {
  const x0 = Math.max(0, Math.floor(viewport.x * scale) + 1);
  const y0 = Math.max(0, Math.floor(viewport.y * scale) + 1);
  const x1 = Math.min(image.width, Math.ceil((viewport.x + viewport.width) * scale) - 1);
  const y1 = Math.min(image.height, Math.ceil((viewport.y + viewport.height) * scale) - 1);
  if (x1 <= x0 || y1 <= y0) return 0;
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * image.width + x) * 4;
      const r = image.data[o]!, g = image.data[o + 1]!, b = image.data[o + 2]!;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    }
  }
  return Math.max(maxR - minR, maxG - minG, maxB - minB);
}
