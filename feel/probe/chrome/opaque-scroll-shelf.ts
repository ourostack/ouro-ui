import { allowed, finding, radius, visible, type ChromeFinding } from "./common.ts";

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const MIN_SHELF_HEIGHT = 24;
const MAX_SHELF_HEIGHT = 96;
const MIN_WIDTH_SHARE = 0.7;
const MIN_PANE_WIDTH = 120;
const MIN_PANE_HEIGHT = 80;
const MIN_PILL_PANE_HEIGHT = 100;
const MAX_VERTICAL_GAP = 4;
const MAX_PILL_SHELF_GAP = 8;
const OPAQUE_ALPHA = 230;
const VISIBLE_ALPHA = 10;
const COLOR_MATCH_DELTA = 6;
const MIN_SEPARATOR_BLUR_PX = 1;
const MIN_PILL_BLUR_PX = 4;
const MIN_PILL_HEIGHT = 24;
const MAX_PILL_HEIGHT = 64;
const MAX_PILL_WIDTH_SHARE = 0.85;
const MAX_PILL_TOP_INSET = 40;
const MIN_PILL_RADIUS_SHARE = 0.35;
const RULE_MAX_HEIGHT = 4;

const ALLOW_RULES = ["opaque-scroll-shelf", "opaqueScrollShelf"] as const;

function createColorParser(): (raw: string) => Rgba | null {
  const cache = new Map<string, Rgba | null>();
  let ctx: CanvasRenderingContext2D | null | undefined;
  return (raw: string): Rgba | null => {
    const key = raw.trim();
    if (cache.has(key)) return cache.get(key)!;
    let parsed: Rgba | null = null;
    if (key === "" || key === "transparent" || key === "rgba(0, 0, 0, 0)") {
      parsed = { r: 0, g: 0, b: 0, a: 0 };
    } else {
      const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(key);
      if (rgb !== null) {
        const alpha = rgb[4] === undefined ? 1 : rgb[5] === "%" ? Number(rgb[4]) / 100 : Number(rgb[4]);
        parsed = {
          r: Math.round(Number(rgb[1])),
          g: Math.round(Number(rgb[2])),
          b: Math.round(Number(rgb[3])),
          a: Math.round(Math.max(0, Math.min(1, alpha)) * 255),
        };
      } else {
        if (ctx === undefined) {
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          ctx = canvas.getContext("2d", { willReadFrequently: true });
        }
        if (ctx) {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = "rgba(0, 0, 0, 0)";
          ctx.fillStyle = key;
          ctx.fillRect(0, 0, 1, 1);
          const data = ctx.getImageData(0, 0, 1, 1).data;
          parsed = { r: data[0]!, g: data[1]!, b: data[2]!, a: data[3]! };
        }
      }
    }
    cache.set(key, parsed);
    return parsed;
  };
}

function isOpaque(color: Rgba | null): boolean {
  return color !== null && color.a >= OPAQUE_ALPHA;
}

function colorsMatch(a: Rgba, b: Rgba): boolean {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) <= COLOR_MATCH_DELTA;
}

function effectiveOpacity(element: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
    if (opacity <= 0) return 0;
  }
  return opacity;
}

function resolvedBackground(element: Element, parseColor: (raw: string) => Rgba | null): Rgba {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = parseColor(getComputedStyle(node).backgroundColor);
    if (color !== null && isOpaque(color)) return color;
  }
  return { r: 255, g: 255, b: 255, a: 255 };
}

function backdropBlurPx(element: Element): number {
  const style = getComputedStyle(element);
  const filter = style.getPropertyValue("backdrop-filter") || style.getPropertyValue("-webkit-backdrop-filter");
  if (!filter || filter === "none") return 0;
  let max = 0;
  for (const match of filter.matchAll(/blur\(\s*([\d.]+)px\s*\)/gi)) {
    const value = Number(match[1]);
    if (value > max) max = value;
  }
  return max;
}

function hasMaskFade(element: Element, stopAt: Element | null): boolean {
  for (let node: Element | null = element; node && node !== stopAt; node = node.parentElement) {
    const style = getComputedStyle(node);
    const mask = style.maskImage || style.getPropertyValue("-webkit-mask-image");
    if (mask !== "" && mask !== "none") return true;
  }
  return false;
}

function hasVisibleBorder(element: Element, side: "Top" | "Bottom", bg: Rgba, parseColor: (raw: string) => Rgba | null): boolean {
  const style = getComputedStyle(element);
  const width = parseFloat(style[`border${side}Width`]);
  const borderStyle = style[`border${side}Style`];
  if (width < 0.5 || borderStyle === "none" || borderStyle === "hidden") return false;
  const color = parseColor(style[`border${side}Color`]);
  return color !== null && color.a >= VISIBLE_ALPHA && !colorsMatch(color, bg);
}

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const ch = value[index];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  const tail = value.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitTopLevelSpaces(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = -1;
  for (let index = 0; index < value.length; index++) {
    const ch = value[index]!;
    if (ch === "(") {
      if (start === -1) start = index;
      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    } else if (/\s/.test(ch) && depth === 0) {
      if (start !== -1) {
        parts.push(value.slice(start, index));
        start = -1;
      }
    } else if (start === -1) {
      start = index;
    }
  }
  if (start !== -1) parts.push(value.slice(start));
  return parts;
}

function hasSeparatorShadow(element: Element, bg: Rgba, parseColor: (raw: string) => Rgba | null): boolean {
  const raw = getComputedStyle(element).boxShadow;
  if (!raw || raw === "none") return false;
  for (const layer of splitTopLevelCommas(raw)) {
    const lengths: number[] = [];
    const colorTokens: string[] = [];
    for (const token of splitTopLevelSpaces(layer)) {
      if (/^inset$/i.test(token)) continue;
      if (/^-?[\d.]+(?:px)?$/i.test(token)) lengths.push(parseFloat(token));
      else colorTokens.push(token);
    }
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (x === 0 && y === 0 && blur === 0 && spread === 0) continue;
    const colorText = colorTokens.join(" ").trim();
    const color = colorText ? parseColor(colorText) : parseColor(getComputedStyle(element).color);
    if (color !== null && color.a >= VISIBLE_ALPHA && !colorsMatch(color, bg)) return true;
  }
  return false;
}

function isHorizontalRule(element: Element, minWidth: number, bg: Rgba, parseColor: (raw: string) => Rgba | null): boolean {
  if (!visible(element)) return false;
  const rect = element.getBoundingClientRect();
  if (rect.height > RULE_MAX_HEIGHT || rect.width < minWidth * 0.5) return false;
  if (element.matches("hr, [role=separator]")) return true;
  if (hasVisibleBorder(element, "Top", bg, parseColor) || hasVisibleBorder(element, "Bottom", bg, parseColor)) return true;
  const fill = parseColor(getComputedStyle(element).backgroundColor);
  return fill !== null && fill.a >= VISIBLE_ALPHA && !colorsMatch(fill, bg);
}

function isFlowElement(element: Element): boolean {
  return !/^(absolute|fixed)$/.test(getComputedStyle(element).position);
}

function horizontalOverlap(a: DOMRect, b: DOMRect): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
}

function spansWidth(stripRect: DOMRect, targetRect: DOMRect): boolean {
  return stripRect.width >= targetRect.width * MIN_WIDTH_SHARE && horizontalOverlap(stripRect, targetRect) >= targetRect.width * MIN_WIDTH_SHARE;
}

function resolveOpaqueStrip(candidate: Element, parseColor: (raw: string) => Rgba | null, depth = 0): Element | null {
  const style = getComputedStyle(candidate);
  if (style.backgroundImage !== "none") return null;
  if (effectiveOpacity(candidate) < 0.9) return null;
  const color = parseColor(style.backgroundColor);
  if (isOpaque(color)) return candidate;
  if (color !== null && color.a >= VISIBLE_ALPHA) return null;
  if (depth >= 2) return null;
  const candidateRect = candidate.getBoundingClientRect();
  const visibleChildren = [...candidate.children].filter(visible);
  if (visibleChildren.length !== 1) return null;
  const onlyChild = visibleChildren[0]!;
  const childRect = onlyChild.getBoundingClientRect();
  if (childRect.width < candidateRect.width * 0.9 || childRect.height < candidateRect.height * 0.9) return null;
  return resolveOpaqueStrip(onlyChild, parseColor, depth + 1);
}

function hasBottomSeparatorInside(container: Element, bg: Rgba, parseColor: (raw: string) => Rgba | null): boolean {
  const containerRect = container.getBoundingClientRect();
  for (const child of container.children) {
    if (!visible(child)) continue;
    const childRect = child.getBoundingClientRect();
    if (Math.abs(childRect.bottom - containerRect.bottom) > 2) continue;
    if (childRect.height <= RULE_MAX_HEIGHT && childRect.width >= containerRect.width * 0.5) {
      if (isHorizontalRule(child, containerRect.width, bg, parseColor)) return true;
    }
    if (childRect.width >= containerRect.width * 0.9 && childRect.height >= containerRect.height * 0.9) {
      if (
        backdropBlurPx(child) >= MIN_SEPARATOR_BLUR_PX ||
        hasVisibleBorder(child, "Bottom", bg, parseColor) ||
        hasSeparatorShadow(child, bg, parseColor)
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasVisualSeparator(
  strip: Element,
  candidate: Element,
  scroller: Element,
  pane: Element,
  parent: Element,
  bg: Rgba,
  parseColor: (raw: string) => Rgba | null,
): boolean {
  for (const top of [strip, candidate]) {
    if (backdropBlurPx(top) >= MIN_SEPARATOR_BLUR_PX) return true;
    if (hasVisibleBorder(top, "Bottom", bg, parseColor)) return true;
    if (hasSeparatorShadow(top, bg, parseColor)) return true;
    if (hasBottomSeparatorInside(top, bg, parseColor)) return true;
  }
  for (const bottom of [scroller, pane]) {
    if (hasVisibleBorder(bottom, "Top", bg, parseColor)) return true;
    if (hasSeparatorShadow(bottom, bg, parseColor)) return true;
  }
  return hasMaskFade(scroller, parent);
}

function isFloatingGlassPill(element: Element): boolean {
  if (!visible(element) || allowed(element, ...ALLOW_RULES)) return false;
  if (backdropBlurPx(element) < MIN_PILL_BLUR_PX) return false;
  const rect = element.getBoundingClientRect();
  if (rect.height < MIN_PILL_HEIGHT || rect.height > MAX_PILL_HEIGHT || rect.width < 24) return false;
  const minCorner = Math.min(
    radius(element, "borderTopLeftRadius"),
    radius(element, "borderTopRightRadius"),
    radius(element, "borderBottomRightRadius"),
    radius(element, "borderBottomLeftRadius"),
  );
  return minCorner >= rect.height * MIN_PILL_RADIUS_SHARE;
}

function hasPositionedAncestorInside(element: Element, pane: Element): boolean {
  for (let node: Element | null = element; node && node !== pane; node = node.parentElement) {
    if (/^(absolute|fixed|sticky)$/.test(getComputedStyle(node).position)) return true;
  }
  return false;
}

function floatingHeaderContainer(element: Element, pane: Element): Element | null {
  for (let node: Element | null = element; node && node !== pane; node = node.parentElement) {
    if (node.matches("header, [role=banner], [data-floating]")) return node;
  }
  return pane.matches("header, [role=banner], [data-floating]") ? pane : null;
}

function hasVisibleSiblingContentAfter(element: Element): boolean {
  for (let next = element.nextElementSibling; next; next = next.nextElementSibling) {
    if (!visible(next) || !isFlowElement(next)) continue;
    const rect = next.getBoundingClientRect();
    if (rect.width >= MIN_PANE_WIDTH && rect.height >= MIN_PANE_HEIGHT) return true;
  }
  return false;
}

function hasPaneContentBesideHeader(header: Element, pane: Element): boolean {
  const paneRect = pane.getBoundingClientRect();
  if (paneRect.height < MIN_PILL_PANE_HEIGHT) return false;
  const headerRect = header.getBoundingClientRect();
  if (paneRect.bottom - headerRect.bottom >= MIN_PANE_HEIGHT / 2) return true;
  return [...pane.children].some((child) => child !== header && visible(child) && child.getBoundingClientRect().height >= MIN_PANE_HEIGHT / 2);
}

type PrecedingShelf = { element: Element } | { separated: true } | null;

function precedingFlowShelf(
  pane: Element,
  scrollerWidth: number,
  bg: Rgba | null,
  parseColor: (raw: string) => Rgba | null,
  stopOnRule: boolean,
): PrecedingShelf {
  for (let sib = pane.previousElementSibling; sib; sib = sib.previousElementSibling) {
    if (!visible(sib) || !isFlowElement(sib)) continue;
    if (bg !== null && isHorizontalRule(sib, scrollerWidth, bg, parseColor)) {
      if (stopOnRule) return { separated: true };
      continue;
    }
    return { element: sib };
  }
  return null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function opaqueScrollShelf(): ChromeFinding[] {
  const parseColor = createColorParser();
  const byCandidate = new Map<Element, { strip: Element; related: Element; measurements: Record<string, number> }>();
  const allElements = [...document.querySelectorAll("body *")];

  // Signature A: an opaque shelf directly above a vertically scrollable pane with matching background and no visual separator.
  for (const scroller of allElements) {
    if (!visible(scroller) || scroller.matches("input, textarea, select")) continue;
    const style = getComputedStyle(scroller);
    if (!["auto", "scroll", "overlay"].includes(style.overflowY)) continue;
    if (scroller.scrollHeight <= scroller.clientHeight + 1) continue;
    const scrollerRect = scroller.getBoundingClientRect();
    if (scrollerRect.width < MIN_PANE_WIDTH || scrollerRect.height < MIN_PANE_HEIGHT) continue;
    if (allowed(scroller, ...ALLOW_RULES)) continue;

    const paneBg = resolvedBackground(scroller, parseColor);
    for (let pane: Element | null = scroller; pane && pane !== document.body && pane.parentElement; pane = pane.parentElement) {
      const paneRect = pane.getBoundingClientRect();
      if (Math.abs(paneRect.top - scrollerRect.top) > 2) break;
      const parent = pane.parentElement;
      const prev = precedingFlowShelf(pane, scrollerRect.width, paneBg, parseColor, true);
      if (prev && "separated" in prev) break;
      const candidate = prev?.element ?? null;
      if (!candidate) continue;
      if (allowed(candidate, ...ALLOW_RULES)) continue;
      const candidateRect = candidate.getBoundingClientRect();
      const gapY = scrollerRect.top - candidateRect.bottom;
      if (gapY < -2 || gapY > MAX_VERTICAL_GAP) continue;
      if (candidateRect.height < MIN_SHELF_HEIGHT || candidateRect.height > MAX_SHELF_HEIGHT) continue;
      if (!spansWidth(candidateRect, scrollerRect)) continue;
      const strip = resolveOpaqueStrip(candidate, parseColor);
      if (!strip || allowed(strip, ...ALLOW_RULES)) continue;
      const stripBg = parseColor(getComputedStyle(strip).backgroundColor);
      if (stripBg === null || !isOpaque(stripBg) || !colorsMatch(stripBg, paneBg)) continue;
      if (hasVisualSeparator(strip, candidate, scroller, pane, parent, paneBg, parseColor)) continue;

      if (!byCandidate.has(candidate)) {
        byCandidate.set(candidate, {
          strip,
          related: scroller,
          measurements: {
            opaqueShelf: 1,
            pushedFloatingPills: 0,
            shelfHeight: round1(candidateRect.height),
            widthRatio: Math.round((horizontalOverlap(candidateRect, scrollerRect) / scrollerRect.width) * 100) / 100,
            gap: round1(gapY),
          },
        });
      }
      break;
    }
  }

  // Signature B: a full-width chrome strip directly above a pane that already has floating glass header pills, pushing them down.
  const pills = allElements.filter(isFloatingGlassPill);
  for (const pill of pills) {
    const pillRect = pill.getBoundingClientRect();
    for (let pane = pill.parentElement; pane && pane !== document.body && pane.parentElement; pane = pane.parentElement) {
      if (allowed(pane, ...ALLOW_RULES)) break;
      const paneRect = pane.getBoundingClientRect();
      if (paneRect.width < MIN_PANE_WIDTH) continue;
      const header = floatingHeaderContainer(pill, pane);
      const isDirectHeader = header === pane;
      if (isDirectHeader) {
        if (paneRect.height < MIN_PILL_HEIGHT || !hasVisibleSiblingContentAfter(pane)) continue;
      } else {
        if (paneRect.height < MIN_PILL_PANE_HEIGHT) continue;
        const positioned = hasPositionedAncestorInside(pill, pane);
        const headerInPane = header !== null && hasPaneContentBesideHeader(header, pane);
        if (!positioned && !headerInPane) continue;
      }
      if (pillRect.width > paneRect.width * MAX_PILL_WIDTH_SHARE) continue;
      const pillTopOffset = pillRect.top - paneRect.top;
      if (pillTopOffset < -2 || pillTopOffset > MAX_PILL_TOP_INSET) continue;

      const paneBg = resolvedBackground(pane, parseColor);
      const prev = precedingFlowShelf(pane, paneRect.width, paneBg, parseColor, false);
      const candidate = prev && "element" in prev ? prev.element : null;
      if (!candidate || allowed(candidate, ...ALLOW_RULES)) continue;
      const candidateRect = candidate.getBoundingClientRect();
      const gapY = paneRect.top - candidateRect.bottom;
      if (gapY < -2 || gapY > MAX_PILL_SHELF_GAP) continue;
      if (candidateRect.height < MIN_SHELF_HEIGHT || candidateRect.height > MAX_SHELF_HEIGHT) continue;
      if (!spansWidth(candidateRect, paneRect)) continue;

      const existing = byCandidate.get(candidate);
      if (existing) {
        existing.measurements.pushedFloatingPills = 1;
        existing.measurements.pillTopOffset = round1(pillTopOffset);
      } else {
        byCandidate.set(candidate, {
          strip: candidate,
          related: pill,
          measurements: {
            opaqueShelf: 0,
            pushedFloatingPills: 1,
            shelfHeight: round1(candidateRect.height),
            widthRatio: Math.round((horizontalOverlap(candidateRect, paneRect) / paneRect.width) * 100) / 100,
            gap: round1(gapY),
            pillTopOffset: round1(pillTopOffset),
          },
        });
      }
      break;
    }
  }

  return [...byCandidate.values()].map(({ strip, related, measurements }) => finding(strip, measurements, related));
}
