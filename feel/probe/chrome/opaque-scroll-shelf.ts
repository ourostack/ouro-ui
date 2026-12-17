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
const VEIL_EDGE_INSETS = [2, 16];
const VEIL_X_SHARES = [0.15, 0.5, 0.85];
const MIN_VEIL_HEIGHT = 8;
const MAX_VEIL_SHARE = 0.5;
const MIN_BACKING_WIDTH_SHARE = 0.9;
const BACKING_EDGE_SLACK = 2;
const FADE_SOLID_ALPHA = 204;
const FADE_CLEAR_ALPHA = 26;
const OVERLAY_LAYER = 'dialog, [popover], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"]';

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

type Edge = "top" | "bottom";
type Side = "Top" | "Bottom";

// The side of a shelf that faces its scroller: a shelf above meets it with its bottom, a shelf below with its top.
function facing(edge: Edge): { shelf: Side; scroller: Side } {
  return edge === "top" ? { shelf: "Bottom", scroller: "Top" } : { shelf: "Top", scroller: "Bottom" };
}

function hasSeparatorInside(container: Element, side: Side, bg: Rgba, parseColor: (raw: string) => Rgba | null): boolean {
  const containerRect = container.getBoundingClientRect();
  for (const child of container.children) {
    if (!visible(child)) continue;
    const childRect = child.getBoundingClientRect();
    if (Math.abs(side === "Bottom" ? childRect.bottom - containerRect.bottom : childRect.top - containerRect.top) > 2) continue;
    if (childRect.height <= RULE_MAX_HEIGHT && childRect.width >= containerRect.width * 0.5) {
      if (isHorizontalRule(child, containerRect.width, bg, parseColor)) return true;
    }
    if (childRect.width >= containerRect.width * 0.9 && childRect.height >= containerRect.height * 0.9) {
      if (
        backdropBlurPx(child) >= MIN_SEPARATOR_BLUR_PX ||
        hasVisibleBorder(child, side, bg, parseColor) ||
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
  paneElement: Element,
  parent: Element,
  edge: Edge,
  bg: Rgba,
  parseColor: (raw: string) => Rgba | null,
): boolean {
  const sides = facing(edge);
  for (const shelf of [strip, candidate]) {
    if (backdropBlurPx(shelf) >= MIN_SEPARATOR_BLUR_PX) return true;
    if (hasVisibleBorder(shelf, sides.shelf, bg, parseColor)) return true;
    if (hasSeparatorShadow(shelf, bg, parseColor)) return true;
    if (hasSeparatorInside(shelf, sides.shelf, bg, parseColor)) return true;
  }
  for (const pane of [scroller, paneElement]) {
    if (hasVisibleBorder(pane, sides.scroller, bg, parseColor)) return true;
    if (hasSeparatorShadow(pane, bg, parseColor)) return true;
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

function adjacentFlowShelf(
  pane: Element,
  edge: Edge,
  scrollerWidth: number,
  bg: Rgba | null,
  parseColor: (raw: string) => Rgba | null,
  stopOnRule: boolean,
): PrecedingShelf {
  const step = (node: Element) => (edge === "top" ? node.previousElementSibling : node.nextElementSibling);
  for (let sib = step(pane); sib; sib = step(sib)) {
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

function isScroller(element: Element): boolean {
  if (!visible(element) || element.matches("input, textarea, select")) return false;
  if (!["auto", "scroll", "overlay"].includes(getComputedStyle(element).overflowY)) return false;
  if (element.scrollHeight <= element.clientHeight + 1) return false;
  const rect = element.getBoundingClientRect();
  return rect.width >= MIN_PANE_WIDTH && rect.height >= MIN_PANE_HEIGHT;
}

interface Port {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

// The part of a scroller its content scrolls through: its padding box less any scrollbar.
function scrollport(scroller: Element): Port {
  if (scroller === document.scrollingElement) {
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    return { left: 0, top: 0, right: width, bottom: height, width, height };
  }
  const rect = scroller.getBoundingClientRect();
  const left = rect.left + scroller.clientLeft;
  const top = rect.top + scroller.clientTop;
  return { left, top, right: left + scroller.clientWidth, bottom: top + scroller.clientHeight, width: scroller.clientWidth, height: scroller.clientHeight };
}

const COLOR_TOKEN = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\)|\btransparent\b|#[0-9a-f]{3,8}\b/gi;

// A gradient that fades from a near-solid color to clear: a wash over whatever scrolls beneath it.
function isWashFade(image: string, parseColor: (raw: string) => Rgba | null): boolean {
  if (!/gradient\(/i.test(image)) return false;
  let solid = false;
  let clear = false;
  for (const match of image.matchAll(COLOR_TOKEN)) {
    const color = parseColor(match[0]);
    if (color === null) continue;
    if (color.a >= FADE_SOLID_ALPHA) solid = true;
    if (color.a <= FADE_CLEAR_ALPHA) clear = true;
  }
  return solid && clear;
}

type VeilPaint = "opaque" | "fade";

function veilPaint(node: Element, parseColor: (raw: string) => Rgba | null): VeilPaint | null {
  const opacity = effectiveOpacity(node);
  if (opacity < 0.1) return null;
  const layers = [getComputedStyle(node), getComputedStyle(node, "::before"), getComputedStyle(node, "::after")];
  for (const [index, style] of layers.entries()) {
    if (index > 0 && (style.content === "none" || style.content === "normal" || style.display === "none")) continue;
    if (isWashFade(style.backgroundImage, parseColor)) return "fade";
  }
  if (opacity < 0.9) return null;
  for (const [index, style] of layers.entries()) {
    if (index > 0 && (style.content === "none" || style.content === "normal" || style.display === "none")) continue;
    // Frosted glass lets what scrolls beneath show through; only a solid fill hides it.
    if (isOpaque(parseColor(style.backgroundColor))) return "opaque";
  }
  return null;
}

function staysPut(element: Element): boolean {
  return /^(fixed|sticky)$/.test(getComputedStyle(element).position);
}

// What sits over a scroller at a point, from the top: each element that paints above its content and does not scroll with
// it, up to the first piece of content. Hit testing reads paint order; pointer events are forced on for that one read, so a
// veil that lets clicks through (a pointer-events: none fade) is still found.
function coveringChains(scroller: Element, x: number, y: number): Element[][] {
  const chains: Element[][] = [];
  for (const hit of document.elementsFromPoint(x, y)) {
    if (hit === scroller || hit.contains(scroller)) break;
    const chain: Element[] = [];
    if (scroller.contains(hit)) {
      let root: Element | null = null;
      for (let node: Element | null = hit; node && node !== scroller; node = node.parentElement) {
        chain.push(node);
        if (staysPut(node)) root = node;
      }
      if (root === null) break;
      chain.length = chain.indexOf(root) + 1;
    } else {
      for (let node: Element | null = hit; node && !node.contains(scroller); node = node.parentElement) chain.push(node);
    }
    if (chain.some((node) => node.matches(OVERLAY_LAYER))) break;
    chains.push(chain);
  }
  return chains;
}

function holdsControl(element: Element): boolean {
  return element.querySelector('button, textarea, input, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]') !== null;
}

export function opaqueScrollShelf(): ChromeFinding[] {
  const parseColor = createColorParser();
  const byCandidate = new Map<Element, { strip: Element; related: Element; measurements: Record<string, number> }>();
  const allElements = [...document.querySelectorAll("body *")];

  // Signature A: an opaque shelf directly above or below a vertically scrollable pane with matching background and no
  // visual separator, so scrolled content ends in a hard cut against it.
  for (const scroller of allElements) {
    if (!isScroller(scroller)) continue;
    const scrollerRect = scroller.getBoundingClientRect();
    if (allowed(scroller, ...ALLOW_RULES)) continue;

    const paneBg = resolvedBackground(scroller, parseColor);
    for (const edge of ["top", "bottom"] as const) {
      for (let pane: Element | null = scroller; pane && pane !== document.body && pane.parentElement; pane = pane.parentElement) {
        const paneRect = pane.getBoundingClientRect();
        if (Math.abs(edge === "top" ? paneRect.top - scrollerRect.top : paneRect.bottom - scrollerRect.bottom) > 2) break;
        const parent = pane.parentElement;
        const next = adjacentFlowShelf(pane, edge, scrollerRect.width, paneBg, parseColor, true);
        if (next && "separated" in next) break;
        const candidate = next?.element ?? null;
        if (!candidate) continue;
        if (allowed(candidate, ...ALLOW_RULES)) continue;
        const candidateRect = candidate.getBoundingClientRect();
        const gapY = edge === "top" ? scrollerRect.top - candidateRect.bottom : candidateRect.top - scrollerRect.bottom;
        if (gapY < -2 || gapY > MAX_VERTICAL_GAP) continue;
        if (candidateRect.height < MIN_SHELF_HEIGHT || candidateRect.height > MAX_SHELF_HEIGHT) continue;
        if (!spansWidth(candidateRect, scrollerRect)) continue;
        const strip = resolveOpaqueStrip(candidate, parseColor);
        if (!strip || allowed(strip, ...ALLOW_RULES)) continue;
        const stripBg = parseColor(getComputedStyle(strip).backgroundColor);
        if (stripBg === null || !isOpaque(stripBg) || !colorsMatch(stripBg, paneBg)) continue;
        if (hasVisualSeparator(strip, candidate, scroller, pane, parent, edge, paneBg, parseColor)) continue;

        if (!byCandidate.has(candidate)) {
          byCandidate.set(candidate, {
            strip,
            related: scroller,
            measurements: {
              opaqueShelf: 1,
              pushedFloatingPills: 0,
              bottomEdge: edge === "bottom" ? 1 : 0,
              shelfHeight: round1(candidateRect.height),
              widthRatio: Math.round((horizontalOverlap(candidateRect, scrollerRect) / scrollerRect.width) * 100) / 100,
              gap: round1(gapY),
            },
          });
        }
        break;
      }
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
      const prev = adjacentFlowShelf(pane, "top", paneRect.width, paneBg, parseColor, false);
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

  // Signature C: a layer that stays put over a scroller's top or bottom edge and hides what scrolls beneath it, either a
  // solid strip that reaches the edge across the scroller's width (the backing behind a floating composer or status card) or
  // a fade from solid to clear. A card that floats with clear margins, frosted glass and overlays are left alone.
  const forceHits = document.createElement("style");
  forceHits.dataset["ouroFeelInternal"] = "hit-test";
  forceHits.textContent = "*, *::before, *::after { pointer-events: auto !important; }";
  const veils = new Map<Element, { scroller: Element; edges: Set<Edge>; paint: VeilPaint }>();
  document.head.append(forceHits);
  try {
    const scrollers = allElements.filter(isScroller);
    const root = document.scrollingElement;
    if (root && root.scrollHeight > window.innerHeight + 1) scrollers.push(root);
    for (const scroller of scrollers) {
      if (allowed(scroller, ...ALLOW_RULES)) continue;
      const port = scrollport(scroller);
      for (const edge of ["top", "bottom"] as const) {
        for (const inset of VEIL_EDGE_INSETS) {
          const y = edge === "top" ? port.top + inset : port.bottom - inset;
          for (const share of VEIL_X_SHARES) {
            for (const chain of coveringChains(scroller, port.left + port.width * share, y)) {
              for (const node of chain) {
                if (veils.has(node)) {
                  veils.get(node)!.edges.add(edge);
                  break;
                }
                if (allowed(node, ...ALLOW_RULES)) break;
                const rect = node.getBoundingClientRect();
                const width = horizontalOverlap(rect, port as DOMRect);
                const height = Math.min(rect.bottom, port.bottom) - Math.max(rect.top, port.top);
                if (height < MIN_VEIL_HEIGHT || height > port.height * MAX_VEIL_SHARE) continue;
                const paint = veilPaint(node, parseColor);
                if (paint === "fade" && width >= port.width * MIN_WIDTH_SHARE) {
                  veils.set(node, { scroller, edges: new Set([edge]), paint });
                  break;
                }
                const reachesEdge = edge === "top" ? rect.top <= port.top + BACKING_EDGE_SLACK : rect.bottom >= port.bottom - BACKING_EDGE_SLACK;
                if (paint === "opaque" && reachesEdge && width >= port.width * MIN_BACKING_WIDTH_SHARE) {
                  veils.set(node, { scroller, edges: new Set([edge]), paint });
                  break;
                }
              }
            }
          }
        }
      }
    }
  } finally {
    forceHits.remove();
  }
  for (const [veil, { scroller, edges, paint }] of veils) {
    if (byCandidate.has(veil)) continue;
    const rect = veil.getBoundingClientRect();
    const port = scrollport(scroller);
    byCandidate.set(veil, {
      strip: veil,
      related: scroller,
      measurements: {
        opaqueShelf: 0,
        pushedFloatingPills: 0,
        opaqueVeil: paint === "opaque" ? 1 : 0,
        fadeVeil: paint === "fade" ? 1 : 0,
        backsControl: paint === "opaque" && holdsControl(veil) ? 1 : 0,
        bottomEdge: edges.has("bottom") ? 1 : 0,
        shelfHeight: round1(Math.min(rect.bottom, port.bottom) - Math.max(rect.top, port.top)),
        widthRatio: Math.round((horizontalOverlap(rect, port as DOMRect) / port.width) * 100) / 100,
      },
    });
  }

  return [...byCandidate.values()].map(({ strip, related, measurements }) => finding(strip, measurements, related));
}
