export { findOverlaps };
export type { OverlapOptions };

import type { PageIssue } from "./size-check.ts";
import type { FocusRingBaseline } from "./theme-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside the function. It scrolls through
// the page and reports any line of text that collides with another line of text, or with a picture, inside the same
// section. Sticky headings are checked where they sit at each scroll position. Text that belongs to one block (its own
// lines, or a block and the blocks inside it) never counts against itself; text a line clamp or overflow cuts away
// doesn't count, nor does the part of a picture a clipping box cuts away; an opaque sticky or fixed bar, and an opaque
// overlay (an open dialog, menu, listbox, popover or tooltip, or a panel of 120×48 or more floating fixed or absolute,
// not a badge), covers what is under it rather than colliding with it; and a label on an opaque backing of its own (a
// chip on a picture) reads.
// An element opts out with data-ouro-allow="overlap" and data-ouro-allow-why="<reason>", or, in an app whose own rules
// keep data-ouro-* for Ouro's components, data-overlap-ignore="<reason>", which stays; art drawn as a backdrop behind
// words needs it.

interface OverlapOptions {
  slack?: number;
  maxSteps?: number;
  clearance?: boolean;
  currentOnly?: boolean;
  focusOnly?: boolean;
}

interface Item {
  kind: "text" | "image" | "surface" | "effect";
  el: Element;
  block: Element;
  section: Element;
  rect: { left: number; right: number; top: number; bottom: number };
  raw: { left: number; right: number; top: number; bottom: number };
  cover: Element | null;
  effect?: "shadow" | "pseudo";
  placeholder?: { left: number; right: number; top: number; bottom: number };
}

function findOverlaps({ slack = 2, maxSteps = 40, clearance = false, currentOnly = false, focusOnly = false }: OverlapOptions = {}): PageIssue[] {
  const styles = new WeakMap<Element, CSSStyleDeclaration>();
  const pseudoStyles = new WeakMap<Element, Map<string, CSSStyleDeclaration>>();
  const getComputedStyle = (el: Element, pseudo?: string | null) => {
    if (pseudo) {
      let parts = pseudoStyles.get(el);
      if (!parts) { parts = new Map(); pseudoStyles.set(el, parts); }
      let style = parts.get(pseudo);
      if (!style) { style = window.getComputedStyle(el, pseudo); parts.set(pseudo, style); }
      return style;
    }
    let style = styles.get(el);
    if (!style) { style = window.getComputedStyle(el); styles.set(el, style); }
    return style;
  };
  let boxes = new WeakMap<Element, DOMRect>();
  let visibility = new WeakMap<Element, boolean>();
  let ancestorVisibility = new WeakMap<Element, boolean>();
  let clips = new WeakMap<Element, { left: number; right: number; top: number; bottom: number }>();
  let covers = new WeakMap<Element, Element | null>();
  let blocks = new WeakMap<Element, Element>();
  let sections = new WeakMap<Element, Element>();
  const rectOf = (el: Element) => {
    let box = boxes.get(el);
    if (!box) { box = el.getBoundingClientRect(); boxes.set(el, box); }
    return box;
  };
  const ignored = "[hidden], .visually-hidden, .sr-only, template, details:not([open]) > :not(summary)";
  // Whether an element, or one around it, opts out: data-ouro-allow="overlap" (or "all") with a reason, or
  // data-overlap-ignore with its reason as its value. A reason of spaces is no reason; the page is read, never rewritten.
  const reasonOf = (el: Element, name: string) => (el.getAttribute(name) ?? "").trim();
  const transparentColor = (color: string) => color === "transparent" || /\/\s*0(?:\.0+)?\s*\)$/.test(color) ||
    /^rgba\([^,]*,[^,]*,[^,]*,\s*0(?:\.0+)?\s*\)$/.test(color);
  const alpha = (color: string) => {
    const [, , , value = "1"] = color.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
    return color === "transparent" ? 0 : Number(value);
  };
  const bordersOf = (style: CSSStyleDeclaration) => [
    ["top", parseFloat(style.borderTopWidth), style.borderTopColor],
    ["right", parseFloat(style.borderRightWidth), style.borderRightColor],
    ["bottom", parseFloat(style.borderBottomWidth), style.borderBottomColor],
    ["left", parseFloat(style.borderLeftWidth), style.borderLeftColor],
  ] as const;
  const borderRect = (box: Item["rect"], side: "top" | "right" | "bottom" | "left", width: number) => ({
    left: side === "right" ? box.right - width : box.left,
    right: side === "left" ? box.left + width : box.right,
    top: side === "bottom" ? box.bottom - width : box.top,
    bottom: side === "top" ? box.top + width : box.bottom,
  });
  const optedOut = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = reasonOf(n, "data-ouro-allow").split(/\s+/);
      if ((!clearance && reasonOf(n, "data-overlap-ignore")) || ((rules.includes(clearance ? "clearance" : "overlap") || rules.includes("all")) && reasonOf(n, "data-ouro-allow-why"))) return true;
    }
    return false;
  };
  const markedOverlay = (el: Element, other: Element) => {
    for (let node: Element | null = el; node && !node.contains(other); node = node.parentElement) {
      const rules = reasonOf(node, "data-ouro-allow").split(/\s+/);
      if (reasonOf(node, "data-overlap-ignore") || (rules.includes("overlap") && reasonOf(node, "data-ouro-allow-why"))) return true;
    }
    return false;
  };
  const sectionOf = (el: Element) => {
    let section = sections.get(el);
    if (!section) {
      section = el.closest("main > section, section, footer, [data-ouro-section]") ?? document.body;
      sections.set(el, section);
    }
    return section;
  };
  const ancestorsVisible = (node: Element | null): boolean => {
    const path: Element[] = [];
    while (node && node !== document.documentElement && !ancestorVisibility.has(node)) {
      path.push(node);
      const style = getComputedStyle(node);
      let shown = !(Number(style.opacity) <= 0.05) && !/inset\(50%\)/.test(style.clipPath);
      if (shown && (style.clip !== "auto" || style.clipPath !== "none")) {
        const box = rectOf(node);
        shown = !(box.width <= 1 && box.height <= 1);
      }
      if (!shown) {
        ancestorVisibility.set(node, false);
        break;
      }
      node = node.parentElement;
    }
    const shown = node && node !== document.documentElement ? ancestorVisibility.get(node)! : true;
    for (const ancestor of path) ancestorVisibility.set(ancestor, shown);
    return shown;
  };
  const visible = (el: Element) => {
    const saved = visibility.get(el);
    if (saved !== undefined) return saved;
    const style = getComputedStyle(el);
    // Opacity isn't inherited in computed style, so a faded-out ancestor (a hover-only toolbar) hides its text too.
    const shown = !el.closest(ignored) && !optedOut(el) && style.visibility !== "hidden" &&
      style.display !== "none" && ancestorsVisible(el);
    visibility.set(el, shown);
    return shown;
  };
  const blockOf = (el: Element) => {
    const saved = blocks.get(el);
    if (saved) return saved;
    for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
      const display = getComputedStyle(node).display;
      if (display !== "inline" && display !== "contents") { blocks.set(el, node); return node; }
    }
    blocks.set(el, document.body);
    return document.body;
  };
  const describe = (el: Element) =>
    `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""} "${(el.textContent || el.getAttribute("aria-label") || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ").slice(0, 50)}"`;
  const clipOf = (el: Element): { left: number; right: number; top: number; bottom: number } => {
    const path: Element[] = [];
    let node: Element | null = el;
    while (node && node !== document.documentElement && !clips.has(node)) {
      path.push(node);
      node = node.parentElement;
    }
    let box = node && node !== document.documentElement
      ? clips.get(node)!
      : { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
    for (let index = path.length - 1; index >= 0; index--) {
      const ancestor = path[index]!;
      const style = getComputedStyle(ancestor);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const r = rectOf(ancestor);
        box = { ...box };
        if (style.overflowX !== "visible") {
          box.left = Math.max(box.left, r.left);
          box.right = Math.min(box.right, r.right);
        }
        if (style.overflowY !== "visible") {
          box.top = Math.max(box.top, r.top);
          box.bottom = Math.min(box.bottom, r.bottom);
        }
      }
      clips.set(ancestor, box);
    }
    return box;
  };
  // The layer an element is drawn on, when it covers what is under it: the nearest sticky or fixed bar with a fill, or
  // the nearest overlay with an opaque fill on it or on a box between it and the element. Text on one layer and text on
  // another don't collide: the one on top hides the other.
  // data-ouro=tooltip covers Ouro's own Tooltip popup, which carries no role=tooltip of its own and, under 120x48, misses
  // the floating-panel fallback below.
  const overlay = "[role=dialog], [role=alertdialog], dialog, [role=menu], [role=listbox], [role=tooltip], [data-ouro=tooltip], [data-ouro-message-time-tooltip], [data-ouro=navigation-menu-popup], [popover], [data-popover]";
  const partialCovers = new Map<Element, Element>();
  const coverOf = (el: Element) => {
    const saved = covers.get(el);
    if (saved !== undefined) return saved;
    let cover: Element | null = null;
    let opaque = false;
    let opaqueBacking: Element | null = null;
    let floatingToolbar: Element | null = null;
    for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      const filled = style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
      const [, , , alpha = "1"] = style.backgroundColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
      if (filled && Number(alpha) >= 0.9) {
        opaque = true;
        opaqueBacking = node;
      }
      if (node.matches("[role=toolbar]") && filled &&
        (Number(alpha) >= 0.9 || (Number(alpha) >= 0.6 && /blur\(/.test(style.backdropFilter)))) floatingToolbar = node;
      if ((style.position === "sticky" || style.position === "fixed") && filled) { cover = node; break; }
      if (style.position === "sticky" && opaqueBacking) {
        partialCovers.set(opaqueBacking, node);
        cover = opaqueBacking;
        break;
      }
      const box = rectOf(node);
      const floating = (style.position === "absolute" || style.position === "fixed") && box.width >= 120 && box.height >= 48;
      const toolbar = node.matches("[role=toolbar]") && (style.position === "absolute" || style.position === "fixed");
      if (floatingToolbar && /absolute|fixed/.test(style.position)) { cover = floatingToolbar; break; }
      if (opaque && (node.matches(overlay) || floating || toolbar)) { cover = node; break; }
    }
    covers.set(el, cover);
    return cover;
  };
  const svgPaint = (svg: SVGSVGElement) => {
    const boxes: Item["rect"][] = [];
    for (const shape of svg.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon, text, image, use, foreignObject")) {
      if (!(shape instanceof SVGGraphicsElement) || shape.closest("defs, clipPath, mask, marker, symbol, pattern") || !visible(shape)) continue;
      const style = getComputedStyle(shape);
      const fill = style.fill !== "none" && Number(style.fillOpacity) > 0.05;
      const stroke = style.stroke !== "none" && Number(style.strokeOpacity) > 0.05 ? parseFloat(style.strokeWidth) : 0;
      if (!fill && !stroke) continue;
      const box = shape.getBBox();
      const matrix = shape.getScreenCTM();
      if (!matrix) continue;
      const corners = [
        new DOMPoint(box.x, box.y), new DOMPoint(box.x + box.width, box.y),
        new DOMPoint(box.x, box.y + box.height), new DOMPoint(box.x + box.width, box.y + box.height),
      ].map((point) => point.matrixTransform(matrix));
      const scaleX = style.vectorEffect === "non-scaling-stroke" ? 1 : Math.hypot(matrix.a, matrix.c);
      const scaleY = style.vectorEffect === "non-scaling-stroke" ? 1 : Math.hypot(matrix.b, matrix.d);
      boxes.push({
        left: Math.min(...corners.map((point) => point.x)) - stroke * scaleX / 2,
        right: Math.max(...corners.map((point) => point.x)) + stroke * scaleX / 2,
        top: Math.min(...corners.map((point) => point.y)) - stroke * scaleY / 2,
        bottom: Math.max(...corners.map((point) => point.y)) + stroke * scaleY / 2,
      });
    }
    if (!boxes.length) return null;
    return {
      left: Math.min(...boxes.map((box) => box.left)),
      right: Math.max(...boxes.map((box) => box.right)),
      top: Math.min(...boxes.map((box) => box.top)),
      bottom: Math.max(...boxes.map((box) => box.bottom)),
    };
  };
  type SvgHole =
    | { box: DOMRect; inverse: DOMMatrix; stroke: number; nonScaling: boolean }
    | { bounds: Item["rect"] }
    | { points: DOMPoint[]; radius: number };
  const svgHoles = new Map<SVGSVGElement, SvgHole[] | null>();
  const insideSvgHole = (item: Item, box: Item["rect"], gap: number) => {
    if (!(item.el instanceof SVGSVGElement)) return false;
    const svg = item.el;
    if (!svgHoles.has(svg)) {
      const holes: SvgHole[] = [];
      let safe = getComputedStyle(svg).filter === "none";
      for (let node = svg.parentElement; node && node !== document.body; node = node.parentElement) {
        if (getComputedStyle(node).filter !== "none") safe = false;
      }
      for (const shape of svg.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon, text, image, use, foreignObject")) {
        if (!(shape instanceof SVGGraphicsElement) || shape.closest("defs, clipPath, mask, marker, symbol, pattern") || !visible(shape)) continue;
        const style = getComputedStyle(shape);
        const fill = style.fill !== "none" && Number(style.fillOpacity) > 0.05;
        const stroke = style.stroke !== "none" && Number(style.strokeOpacity) > 0.05 ? parseFloat(style.strokeWidth) : 0;
        if (!fill && !stroke) continue;
        if (fill || !Number.isFinite(stroke) || [style.markerStart, style.markerMid, style.markerEnd].some((marker) => marker !== "none")) { safe = false; break; }
        for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) {
          if (getComputedStyle(node).filter !== "none") safe = false;
        }
        const matrix = shape.getScreenCTM();
        if (!matrix) { safe = false; break; }
        const nonScaling = style.vectorEffect === "non-scaling-stroke";
        if (shape.matches("circle, ellipse")) {
          holes.push({ box: shape.getBBox(), inverse: matrix.inverse(), stroke, nonScaling });
        } else if (shape instanceof SVGPathElement) {
          const computed = style.getPropertyValue("d").trim();
          const cssPath = /^path\(\s*(["'])(.*?)\1\s*\)$/.exec(computed);
          const data = cssPath?.[2] ?? (computed ? "" : shape.getAttribute("d") ?? "");
          const moves = data.match(/[Mm]/g) ?? [];
          const parts = moves.length === 1 ? [{ path: shape, data }] : (
            moves.length > 1 && !data.includes("m") && /^\s*M/.test(data)
              ? data.trim().split(/(?=M)/).map((part) => {
                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                path.setAttribute("d", part);
                return { path, data: part };
              })
              : []
          );
          if (!parts.length) { safe = false; break; }
          const squared = matrix.a ** 2 + matrix.b ** 2 + matrix.c ** 2 + matrix.d ** 2;
          const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
          const scale = Math.sqrt((squared + Math.sqrt(Math.max(0, squared ** 2 - 4 * determinant ** 2))) / 2);
          const miter = style.strokeLinejoin === "miter" ? parseFloat(style.strokeMiterlimit) : 1;
          if (!Number.isFinite(miter)) { safe = false; break; }
          let samples = 0;
          const number = "[-+]?(?:\\d*\\.\\d+|\\d+\\.?)(?:[eE][-+]?\\d+)?";
          const separator = "(?:\\s*,\\s*|\\s+)";
          const line = new RegExp(`^\\s*[Mm]\\s*${number}${separator}${number}\\s*(?:[HhVv]\\s*${number}|[Ll]\\s*${number}${separator}${number})\\s*$`);
          for (const part of parts) {
            const length = part.path.getTotalLength();
            if (line.test(part.data) && Number.isFinite(length) && length > 0) {
              const from = part.path.getPointAtLength(0);
              const to = part.path.getPointAtLength(length);
              const start = from.matrixTransform(matrix);
              const end = to.matrixTransform(matrix);
              const dx = nonScaling ? end.x - start.x : to.x - from.x;
              const dy = nonScaling ? end.y - start.y : to.y - from.y;
              const distance = Math.hypot(dx, dy);
              if (!Number.isFinite(distance) || distance === 0) { safe = false; break; }
              const half = stroke / 2;
              const tangent = new DOMPoint(dx * half / distance, dy * half / distance);
              const normal = new DOMPoint(-tangent.y, tangent.x);
              const xNormal = nonScaling ? normal.x : matrix.a * normal.x + matrix.c * normal.y;
              const yNormal = nonScaling ? normal.y : matrix.b * normal.x + matrix.d * normal.y;
              const xTangent = nonScaling ? tangent.x : matrix.a * tangent.x + matrix.c * tangent.y;
              const yTangent = nonScaling ? tangent.y : matrix.b * tangent.x + matrix.d * tangent.y;
              const xRadius = style.strokeLinecap === "round" ? half * (nonScaling ? 1 : Math.hypot(matrix.a, matrix.c))
                : Math.abs(xNormal) + (style.strokeLinecap === "square" ? Math.abs(xTangent) : 0);
              const yRadius = style.strokeLinecap === "round" ? half * (nonScaling ? 1 : Math.hypot(matrix.b, matrix.d))
                : Math.abs(yNormal) + (style.strokeLinecap === "square" ? Math.abs(yTangent) : 0);
              if (![xRadius, yRadius].every(Number.isFinite)) { safe = false; break; }
              holes.push({ bounds: {
                left: Math.min(start.x, end.x) - xRadius, right: Math.max(start.x, end.x) + xRadius,
                top: Math.min(start.y, end.y) - yRadius, bottom: Math.max(start.y, end.y) + yRadius,
              } });
              continue;
            }
            const count = Math.ceil(length * scale / 2);
            samples += count;
            if (!Number.isFinite(count) || count < 1 || samples > 4096) { safe = false; break; }
            // Every point is within half a sample's arc length; include that and the furthest stroke join.
            const radius = stroke * Math.max(1, miter, style.strokeLinecap === "square" ? Math.SQRT2 : 1) * (nonScaling ? 1 : scale) / 2 + length * scale / count / 2;
            const points = Array.from({ length: count + 1 }, (_, index) => part.path.getPointAtLength(length * index / count).matrixTransform(matrix));
            holes.push({ points, radius });
          }
        } else {
          safe = false;
          break;
        }
      }
      svgHoles.set(svg, safe && holes.length ? holes : null);
    }
    const holes = svgHoles.get(svg);
    if (!holes) return false;
    return holes.every((hole) => {
      if ("bounds" in hole) {
        return hole.bounds.right + gap <= box.left || hole.bounds.left - gap >= box.right ||
          hole.bounds.bottom + gap <= box.top || hole.bounds.top - gap >= box.bottom;
      }
      if ("points" in hole) {
        const radius = hole.radius + gap;
        return hole.points.every(({ x, y }) => x + radius < box.left || x - radius > box.right || y + radius < box.top || y - radius > box.bottom);
      }
      const { box: ellipse, inverse, stroke, nonScaling } = hole;
      const rx = ellipse.width / 2;
      const ry = ellipse.height / 2;
      if (!(rx > 0 && ry > 0)) return false;
      const screenRadius = Math.hypot(inverse.a / rx, inverse.c / rx, inverse.b / ry, inverse.d / ry);
      const strokeRadius = nonScaling ? stroke * screenRadius / 2 : stroke * Math.hypot(1 / rx, 1 / ry) / 2;
      return [
        new DOMPoint(box.left, box.top), new DOMPoint(box.right, box.top),
        new DOMPoint(box.left, box.bottom), new DOMPoint(box.right, box.bottom),
      ].every((point) => {
        const local = point.matrixTransform(inverse);
        return Math.hypot((local.x - ellipse.x - rx) / rx, (local.y - ellipse.y - ry) / ry) + strokeRadius + gap * screenRadius < 1;
      });
    });
  };
  const clippedAvatars = new WeakMap<SVGSVGElement, WeakMap<Element, boolean>>();
  const clipContains = (surface: Element): ((x: number, y: number) => boolean) | null => {
    const surfaceStyle = getComputedStyle(surface);
    const size = (dimension: "width" | "height") => {
      const sides = dimension === "width" ? ["Left", "Right"] as const : ["Top", "Bottom"] as const;
      const extra = surfaceStyle.boxSizing === "border-box" ? 0 : sides.reduce(
        (sum, side) => sum + parseFloat(surfaceStyle[`padding${side}`]) + parseFloat(surfaceStyle[`border${side}Width`]), 0,
      );
      return parseFloat(surfaceStyle[dimension]) + extra;
    };
    const width = size("width"), height = size("height");
    if (!(width > 0 && height > 0)) return null;
    let matrix = new DOMMatrix();
    for (let node: Element | null = surface; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.perspective !== "none" || (style.zoom && style.zoom !== "normal" && Number(style.zoom) !== 1)) return null;
      const part = new DOMMatrix();
      if (style.rotate !== "none") {
        const angle = /^(-?(?:\d+(?:\.\d+)?|\.\d+))deg$/.exec(style.rotate);
        if (!angle) return null;
        part.rotateSelf(Number(angle[1]));
      }
      if (style.scale !== "none") {
        const values = style.scale.split(/\s+/).map((value) => value.endsWith("%") ? parseFloat(value) / 100 : Number(value));
        if (values.length > 2 || values.some((value) => !Number.isFinite(value))) return null;
        part.scaleSelf(values[0], values[1] ?? values[0]);
      }
      if (style.transform !== "none") {
        const transform = new DOMMatrix(style.transform);
        if (!transform.is2D) return null;
        part.multiplySelf(transform);
      }
      matrix = part.multiply(matrix);
    }
    const box = rectOf(surface);
    const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8) return null;
    // The transformed box's extrema recover its screen-space origin, including ancestor transforms.
    const left = Math.min(0, matrix.a * width, matrix.c * height, matrix.a * width + matrix.c * height);
    const top = Math.min(0, matrix.b * width, matrix.d * height, matrix.b * width + matrix.d * height);
    const inverse = new DOMMatrix([matrix.a, matrix.b, matrix.c, matrix.d, box.left - left, box.top - top]).inverse();
    const clip = surfaceStyle.clipPath;
    const path = new Path2D();
    const match = /^path\(\s*(?:(evenodd|nonzero)\s*,\s*)?(["'])(.*?)\2\s*\)$/.exec(clip);
    let rule: CanvasFillRule = "nonzero";
    if (match) {
      path.addPath(new Path2D(match[3]));
      if (match[1] === "evenodd") rule = "evenodd";
    } else {
      const number = "-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
      const coordinate = `(?:calc\\(100%\\s*[+-]\\s*${number}px\\)|${number}(?:px|%))`;
      const shape = new RegExp(
        `^shape\\((?:nonzero\\s+)?from\\s+0(?:px)?\\s+0(?:px)?\\s*,\\s*hline\\s+to\\s+100%\\s*,\\s*vline\\s+to\\s+100%\\s*,\\s*hline\\s+to\\s+0(?:px)?\\s*,\\s*close\\s*,\\s*move\\s+to\\s+(${coordinate})\\s+(${coordinate})\\s*,\\s*arc\\s+to\\s+(${coordinate})\\s+(${coordinate})\\s+of\\s+(${number})px\\s*,\\s*arc\\s+to\\s+(${coordinate})\\s+(${coordinate})\\s+of\\s+(${number})px\\s*,\\s*close\\s*\\)$`,
      ).exec(clip);
      if (!shape) return null;
      const length = (value: string, dimension: number) => {
        const calc = /^calc\(100%\s*([+-])\s*([\d.]+)px\)$/.exec(value);
        if (calc) return dimension + (calc[1] === "+" ? 1 : -1) * Number(calc[2]);
        return value.endsWith("%") ? parseFloat(value) * dimension / 100 : parseFloat(value);
      };
      const x = length(shape[1]!, width), y = length(shape[2]!, height);
      const oppositeX = length(shape[3]!, width), oppositeY = length(shape[4]!, height);
      const radius = Number(shape[5]);
      const endX = length(shape[6]!, width), endY = length(shape[7]!, height);
      if (radius <= 0 || Math.abs(x - oppositeX - 2 * radius) > 0.01 ||
        Math.abs(y - oppositeY) > 0.01 || Math.abs(x - endX) > 0.01 ||
        Math.abs(y - endY) > 0.01 || Math.abs(radius - Number(shape[8])) > 0.01) return null;
      path.rect(0, 0, width, height);
      path.moveTo(x, y);
      path.arc(x - radius, y, radius, 0, -2 * Math.PI, true);
      path.closePath();
    }
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return null;
    return (x, y) => {
      const point = new DOMPoint(x, y).matrixTransform(inverse);
      return context.isPointInPath(path, point.x, point.y, rule);
    };
  };
  const clippedAvatarPresence = (mark: Item, other: Item) => {
    if (!(mark.el instanceof SVGSVGElement)) return false;
    const presence = mark.el.closest("[data-ouro-avatar-presence]");
    const surface = other.el.closest("[data-ouro-avatar-surface][data-ouro-bite]");
    const avatar = surface?.closest('[data-ouro="avatar"]');
    if (!presence || !surface || !avatar || presence.closest('[data-ouro="avatar"]') !== avatar ||
      getComputedStyle(surface).clipPath === "none") return false;
    let checked = clippedAvatars.get(mark.el);
    if (!checked) { checked = new WeakMap(); clippedAvatars.set(mark.el, checked); }
    const previous = checked.get(surface);
    if (previous !== undefined) return previous;
    const contains = clipContains(surface);
    const hit = contains ?? ((x: number, y: number) => document.elementsFromPoint(x, y).some((el) => el === surface || surface.contains(el)));
    const box = rectOf(surface);
    const clip = clipOf(surface);
    const shown = {
      left: Math.max(box.left, clip.left, 0), right: Math.min(box.right, clip.right, innerWidth),
      top: Math.max(box.top, clip.top, 0), bottom: Math.min(box.bottom, clip.bottom, innerHeight),
    };
    const reachable = contains || (shown.left < shown.right && shown.top < shown.bottom &&
      [0.25, 0.5, 0.75].some((x) => [0.25, 0.5, 0.75].some((y) =>
        hit(shown.left + (shown.right - shown.left) * x, shown.top + (shown.bottom - shown.top) * y))));
    if (!reachable) { checked.set(surface, false); return false; }
    const shapes = [...mark.el.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon, text, image, use, foreignObject")]
      .filter((shape) => !shape.closest("defs, clipPath, mask, marker, symbol, pattern") && visible(shape));
    if (!shapes.length || shapes.some((shape) => !(shape instanceof SVGGeometryElement) || !shape.getScreenCTM())) {
      checked.set(surface, false);
      return false;
    }
    const paint = shapes.map((shape) => {
      const style = getComputedStyle(shape);
      return {
        shape: shape as SVGGeometryElement,
        inverse: (shape as SVGGraphicsElement).getScreenCTM()!.inverse(),
        fill: style.fill !== "none" && Number(style.fillOpacity) > 0.05,
        stroke: style.stroke !== "none" && Number(style.strokeOpacity) > 0.05 && parseFloat(style.strokeWidth) > 0,
      };
    });
    const rect = rectOf(mark.el);
    const markClip = clipOf(mark.el);
    const left = Math.max(box.left, rect.left, clip.left, markClip.left, contains ? -Infinity : 0);
    const right = Math.min(box.right, rect.right, clip.right, markClip.right, contains ? Infinity : innerWidth);
    const top = Math.max(box.top, rect.top, clip.top, markClip.top, contains ? -Infinity : 0);
    const bottom = Math.min(box.bottom, rect.bottom, clip.bottom, markClip.bottom, contains ? Infinity : innerHeight);
    let sampled = false;
    for (let y = Math.floor(top) + 0.5; y < bottom; y++) for (let x = Math.floor(left) + 0.5; x < right; x++) {
      if (x < left || y < top) continue;
      const painted = paint.some(({ shape, inverse, fill, stroke }) => {
        const point = new DOMPoint(x, y).matrixTransform(inverse);
        return (fill && shape.isPointInFill(point)) || (stroke && shape.isPointInStroke(point));
      });
      if (!painted) continue;
      sampled = true;
      if (hit(x, y)) { checked.set(surface, false); return false; }
    }
    checked.set(surface, sampled);
    return sampled;
  };
  const collect = (near?: Item["rect"]) => {
    const intersects = (box: Item["rect"]) => !near ||
      (box.left < near.right && box.right > near.left && box.top < near.bottom && box.bottom > near.top);
    const focused = document.activeElement?.matches(":focus-visible");
    const items: Item[] = [];
    const canvas = clearance ? document.createElement("canvas").getContext("2d") : null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.textContent!.trim() && !node.parentElement!.closest("svg, script, style, noscript") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = node.textContent!;
      const pictograph = clearance && /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(text) &&
        !text.replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200d|\ufe0f|\u20e3/gu, "").trim();
      if (clearance) {
        range.setStart(node, text.search(/\S/));
        range.setEnd(node, text.trimEnd().length);
      }
      // A glyph box is taller than its line when the line height is tight; only the line itself counts.
      const allBoxes = [...range.getClientRects()].filter((box) => box.width > 1 && box.height > 1);
      let boxes = allBoxes.filter(intersects);
      if (!boxes.length) continue;
      const style = getComputedStyle(parent);
      let boxText: string[] | undefined = allBoxes.length === 1 ? [text.trim()] : undefined;
      if (clearance && style.whiteSpace === "pre-wrap" && allBoxes.length > 1) {
        boxes = [];
        const words: string[] = [];
        let singleLineWords = true;
        for (const match of text.matchAll(/\S+/gu)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const allWordBoxes = [...range.getClientRects()].filter((box) => box.width > 1 && box.height > 1);
          if (allWordBoxes.length !== 1) singleLineWords = false;
          const wordBoxes = allWordBoxes.filter(intersects);
          boxes.push(...wordBoxes);
          words.push(...wordBoxes.map(() => match[0]));
        }
        boxText = singleLineWords ? words : undefined;
      }
      if (!boxes.length || !visible(parent)) continue;
      const block = blockOf(parent);
      const fill = style.getPropertyValue("-webkit-text-fill-color") || style.color;
      if (clearance && transparentColor(fill) && style.textShadow === "none" && style.textDecorationLine === "none" &&
        parseFloat(style.getPropertyValue("-webkit-text-stroke-width")) === 0) continue;
      const line = parseFloat(style.lineHeight);
      const scale = parent instanceof HTMLElement && parent.offsetHeight > 0 ? rectOf(parent).height / parent.offsetHeight : 1;
      const scaleX = parent instanceof HTMLElement && parent.offsetWidth > 0 ? rectOf(parent).width / parent.offsetWidth : 1;
      let ink: { ascent: number; top: number; bottom: number } | undefined;
      let overhangs: { left: number; right: number }[] | undefined;
      if (canvas && !pictograph && style.writingMode === "horizontal-tb" && style.textTransform === "none" &&
        style.textDecorationLine === "none" && style.textShadow === "none" &&
        parseFloat(style.getPropertyValue("-webkit-text-stroke-width")) === 0) {
        canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const ascent = canvas.measureText(text.trim()).fontBoundingBoxAscent;
        canvas.font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
        canvas.direction = style.direction === "rtl" ? "rtl" : "ltr";
        const glyphs = canvas.measureText(text.trim());
        const size = parseFloat(style.fontSize) / 100;
        if ([ascent, glyphs.actualBoundingBoxAscent, glyphs.actualBoundingBoxDescent, size, scale].every(Number.isFinite)) {
          ink = { ascent, top: glyphs.actualBoundingBoxAscent * size, bottom: glyphs.actualBoundingBoxDescent * size };
        }
        if (!boxText && boxes.every((box, index) => !boxes.slice(0, index).some((other) => Math.abs(other.top - box.top) < 0.5))) {
          const start = text.search(/\S/);
          const end = text.trimEnd().length;
          const offsets = [start];
          for (const char of text.slice(start, end)) offsets.push(offsets[offsets.length - 1]! + char.length);
          const tops = new Map<number, number>();
          const topAt = (index: number) => {
            if (!tops.has(index)) {
              range.setStart(node, offsets[index]!);
              range.setEnd(node, offsets[index + 1]!);
              const rect = range.getBoundingClientRect();
              tops.set(index, rect.height > 0 ? rect.top : NaN);
            }
            return tops.get(index)!;
          };
          const boundary = (top: number) => {
            let low = 0, high = offsets.length - 1;
            while (low < high) {
              const middle = Math.floor((low + high) / 2);
              const found = topAt(middle);
              if (!Number.isFinite(found)) return -1;
              if (found < top) low = middle + 1;
              else high = middle;
            }
            return low;
          };
          const fragments = boxes.map((box) => {
            const first = boundary(box.top - 0.5);
            const last = boundary(box.top + 0.5);
            return first < 0 || last < 0 ? "" : text.slice(offsets[first], offsets[last]).trim();
          });
          if (fragments.every(Boolean)) boxText = fragments;
        }
        if (boxText && Number.isFinite(size) && Number.isFinite(scaleX)) {
          overhangs = boxText.map((fragment) => {
            const metrics = canvas.measureText(fragment);
            const left = style.direction === "rtl" ? metrics.actualBoundingBoxLeft - metrics.width : metrics.actualBoundingBoxLeft;
            const right = style.direction === "rtl" ? metrics.actualBoundingBoxRight : metrics.actualBoundingBoxRight - metrics.width;
            return { left: Math.max(0, left * size * scaleX), right: Math.max(0, right * size * scaleX) };
          });
        }
      }
      let clip = clipOf(parent);
      const blockStyle = clearance ? getComputedStyle(block) : undefined;
      if (block instanceof HTMLElement && blockStyle?.textOverflow === "ellipsis" &&
        blockStyle.overflowX !== "visible" && blockStyle.writingMode === "horizontal-tb" &&
        block.scrollWidth > block.clientWidth) {
        let inlineFlow = true;
        for (let node: Element | null = parent; node && node !== block; node = node.parentElement) {
          const childStyle = getComputedStyle(node);
          if (childStyle.position !== "static" || childStyle.transform !== "none" || childStyle.float !== "none") {
            inlineFlow = false;
            break;
          }
        }
        if (inlineFlow) {
          const bounds = rectOf(block);
          const scale = block.offsetWidth ? bounds.width / block.offsetWidth : 1;
          clip = {
            ...clip,
            left: Math.max(clip.left, bounds.left + (parseFloat(blockStyle.borderLeftWidth) + parseFloat(blockStyle.paddingLeft)) * scale),
            right: Math.min(clip.right, bounds.right - (parseFloat(blockStyle.borderRightWidth) + parseFloat(blockStyle.paddingRight)) * scale),
          };
        }
      }
      const cover = coverOf(parent);
      for (const [index, box] of boxes.entries()) {
        if (box.width <= 1 || box.height <= 1) continue;
        const trim = Number.isFinite(line) && box.height > line ? (box.height - line) / 2 : 0;
        const baseline = ink ? box.top + ink.ascent * scale : 0;
        const raw = {
          left: box.left - (overhangs?.[index]?.left ?? 0), right: box.right + (overhangs?.[index]?.right ?? 0),
          top: ink ? baseline - ink.top * scale : box.top + trim,
          bottom: ink ? baseline + ink.bottom * scale : box.bottom - trim,
        };
        const rect = { left: Math.max(raw.left, clip.left), right: Math.min(raw.right, clip.right), top: Math.max(raw.top, clip.top), bottom: Math.min(raw.bottom, clip.bottom) };
        if (clearance || (rect.right - rect.left > 1 && rect.bottom - rect.top > 1)) items.push({ kind: pictograph ? "image" : "text", el: parent, block, section: sectionOf(parent), rect, raw, cover });
      }
    }
    if (canvas) for (const el of document.querySelectorAll<HTMLInputElement>("input[placeholder]:placeholder-shown")) {
      if (!/^(text|search|email|url|tel|password|number)$/.test(el.type) || !el.placeholder.trim() || !visible(el)) continue;
      const bounds = rectOf(el);
      if (!intersects(bounds) || el.offsetWidth <= 0 || el.offsetHeight <= 0) continue;
      const style = getComputedStyle(el);
      const hint = getComputedStyle(el, "::placeholder");
      const fill = hint.getPropertyValue("-webkit-text-fill-color") || hint.color;
      if (hint.visibility === "hidden" || hint.display === "none" || Number(hint.opacity) <= 0.05 ||
        (transparentColor(fill) && hint.textShadow === "none" && parseFloat(hint.getPropertyValue("-webkit-text-stroke-width")) === 0)) continue;
      let text = el.placeholder.replace(/[\r\n]/g, "");
      if (hint.textTransform !== "none") {
        const sample = document.createElement("span");
        sample.style.cssText = "all:initial;position:fixed;left:-100000px;top:-100000px;opacity:0;white-space:pre;pointer-events:none";
        sample.style.textTransform = hint.textTransform;
        sample.lang = el.closest("[lang]")?.getAttribute("lang") ?? document.documentElement.lang;
        sample.setAttribute("aria-hidden", "true");
        sample.textContent = text;
        document.body.append(sample);
        text = sample.innerText;
        sample.remove();
      }
      canvas.font = hint.font || `${hint.fontStyle} ${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`;
      canvas.direction = hint.direction === "rtl" ? "rtl" : "ltr";
      canvas.textAlign = "left";
      canvas.letterSpacing = hint.letterSpacing === "normal" ? "0px" : hint.letterSpacing;
      canvas.wordSpacing = hint.wordSpacing === "normal" ? "0px" : hint.wordSpacing;
      if (hint.fontKerning === "auto" || hint.fontKerning === "normal" || hint.fontKerning === "none") canvas.fontKerning = hint.fontKerning;
      const metrics = canvas.measureText(text);
      const scaleX = bounds.width / el.offsetWidth;
      const scaleY = bounds.height / el.offsetHeight;
      const length = (value: string) => parseFloat(value) || 0;
      const content = {
        left: bounds.left + (length(style.borderLeftWidth) + length(style.paddingLeft)) * scaleX,
        right: bounds.right - (length(style.borderRightWidth) + length(style.paddingRight)) * scaleX,
        top: bounds.top + (length(style.borderTopWidth) + length(style.paddingTop)) * scaleY,
        bottom: bounds.bottom - (length(style.borderBottomWidth) + length(style.paddingBottom)) * scaleY,
      };
      content.right = Math.max(content.left, content.right);
      content.bottom = Math.max(content.top, content.bottom);
      const indent = length(hint.textIndent) * scaleX;
      const left = content.left + (hint.direction === "rtl" ? 0 : indent);
      const right = content.right - (hint.direction === "rtl" ? indent : 0);
      const align = hint.textAlign === "start" || hint.textAlign === "match-parent"
        ? (hint.direction === "rtl" ? "right" : "left")
        : hint.textAlign === "end" ? (hint.direction === "rtl" ? "left" : "right") : hint.textAlign;
      const origin = align === "right" ? right - metrics.width * scaleX
        : align === "center" ? (left + right - metrics.width * scaleX) / 2 : left;
      const baseline = (content.top + content.bottom + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) * scaleY) / 2;
      const raw = {
        left: origin - metrics.actualBoundingBoxLeft * scaleX,
        right: origin + metrics.actualBoundingBoxRight * scaleX,
        top: baseline - metrics.actualBoundingBoxAscent * scaleY,
        bottom: baseline + metrics.actualBoundingBoxDescent * scaleY,
      };
      if (![raw.left, raw.right, raw.top, raw.bottom].every(Number.isFinite) || raw.right <= raw.left || raw.bottom <= raw.top) continue;
      const clip = clipOf(el);
      const rect = {
        left: Math.max(raw.left, content.left, clip.left), right: Math.min(raw.right, content.right, clip.right),
        top: Math.max(raw.top, content.top, clip.top), bottom: Math.min(raw.bottom, content.bottom, clip.bottom),
      };
      items.push({ kind: "text", el, block: el, section: sectionOf(el), rect, raw, cover: coverOf(el), placeholder: content });
    }
    for (const el of document.querySelectorAll("img, svg")) {
      if (el.tagName.toLowerCase() === "svg" && el.parentElement?.closest("svg")) continue;
      const box = clearance && el instanceof SVGSVGElement ? svgPaint(el) : rectOf(el);
      if (!box) continue;
      if (!intersects(box) || box.right - box.left < (clearance ? 2 : 40) || box.bottom - box.top < (clearance ? 2 : 40) || !visible(el)) continue;
      // As drawn: what a clipping box around it (a scroller, a collapsed "see more") cuts away doesn't count.
      const clip = clipOf(el);
      const rect = { left: Math.max(box.left, clip.left), right: Math.min(box.right, clip.right), top: Math.max(box.top, clip.top), bottom: Math.min(box.bottom, clip.bottom) };
      if (rect.right - rect.left > 1 && rect.bottom - rect.top > 1) items.push({ kind: "image", el, block: el, section: sectionOf(el), rect, raw: box, cover: coverOf(el) });
    }
    if (clearance) for (const el of document.body.querySelectorAll("*")) {
      if (el instanceof SVGElement || el.matches("img, picture")) continue;
      const style = getComputedStyle(el);
      if (style.display === "contents") continue;
      const bounds = rectOf(el);
      if (focused) {
        let painted: boolean | undefined;
        const addEffect = (raw: Item["rect"], clipFrom: Element, effect: "shadow" | "pseudo") => {
          if (!intersects(raw) || !(painted ??= visible(el))) return;
          const clip = clipOf(clipFrom);
          const rect = { left: Math.max(raw.left, clip.left), right: Math.min(raw.right, clip.right), top: Math.max(raw.top, clip.top), bottom: Math.min(raw.bottom, clip.bottom) };
          if (intersects(rect) && rect.right - rect.left > 0.5 && rect.bottom - rect.top > 0.5) {
            items.push({ kind: "effect", effect, el, block: blockOf(el), section: sectionOf(el), rect, raw, cover: coverOf(el) });
          }
        };
        for (const shadow of style.boxShadow.split(/,(?![^()]*\))/)) {
          if (shadow === "none" || /\binset\b/.test(shadow)) continue;
          const colors = shadow.match(/(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^)]*\)|#[0-9a-f]+/gi) ?? [];
          if (colors.length && !colors.some((color) => alpha(color) > 0.05)) continue;
          const lengths = (shadow.replace(/(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^)]*\)|#[0-9a-f]+/gi, "").match(/-?(?:\d+\.?\d*|\.\d+)px/g) ?? []).map(parseFloat);
          const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
          const edge = spread + blur / 2;
          const outer = { left: bounds.left + x - edge, right: bounds.right + x + edge, top: bounds.top + y - edge, bottom: bounds.bottom + y + edge };
          for (const rect of [
            { ...outer, bottom: Math.min(outer.bottom, bounds.top) },
            { ...outer, top: Math.max(outer.top, bounds.bottom) },
            { left: outer.left, right: Math.min(outer.right, bounds.left), top: Math.max(outer.top, bounds.top), bottom: Math.min(outer.bottom, bounds.bottom) },
            { left: Math.max(outer.left, bounds.right), right: outer.right, top: Math.max(outer.top, bounds.top), bottom: Math.min(outer.bottom, bounds.bottom) },
          ]) addEffect(rect, el.parentElement!, "shadow");
        }
        for (const pseudo of ["::before", "::after"]) {
          const part = getComputedStyle(el, pseudo);
          if (part.content === "none" || part.content === "normal" || part.display === "none" || part.visibility === "hidden" ||
            Number(part.opacity) <= 0.05 || !/^(absolute|fixed)$/.test(part.position)) continue;
          const paints = alpha(part.backgroundColor) > 0.05 || part.backgroundImage !== "none" ||
            [part.borderTopWidth, part.borderRightWidth, part.borderBottomWidth, part.borderLeftWidth].some((width) => parseFloat(width) > 0) ||
            !/^(['"])\1$/.test(part.content);
          if (!paints) continue;
          let containing: Element | null = part.position === "fixed" ? null : el;
          while (containing && getComputedStyle(containing).position === "static") containing = containing.parentElement;
          const parent = containing ? rectOf(containing) : { left: 0, top: 0, width: innerWidth, height: innerHeight };
          const width = parseFloat(part.width) + (part.boxSizing === "border-box" ? 0 : parseFloat(part.paddingLeft) + parseFloat(part.paddingRight) + parseFloat(part.borderLeftWidth) + parseFloat(part.borderRightWidth));
          const height = parseFloat(part.height) + (part.boxSizing === "border-box" ? 0 : parseFloat(part.paddingTop) + parseFloat(part.paddingBottom) + parseFloat(part.borderTopWidth) + parseFloat(part.borderBottomWidth));
          if (!Number.isFinite(width) || !Number.isFinite(height)) continue;
          const left = parent.left + (containing?.clientLeft ?? 0) +
            (part.left !== "auto" ? parseFloat(part.left) : parent.width - (containing?.clientLeft ?? 0) - parseFloat(part.right) - width);
          const top = parent.top + (containing?.clientTop ?? 0) +
            (part.top !== "auto" ? parseFloat(part.top) : parent.height - (containing?.clientTop ?? 0) - parseFloat(part.bottom) - height);
          if (!Number.isFinite(left) || !Number.isFinite(top)) continue;
          const [originX = 0, originY = 0] = part.transformOrigin.split(" ").map(parseFloat);
          const matrix = new DOMMatrix(part.transform === "none" ? undefined : part.transform);
          const corners = [new DOMPoint(0, 0), new DOMPoint(width, 0), new DOMPoint(0, height), new DOMPoint(width, height)].map((point) => {
            const transformed = new DOMPoint(point.x - originX, point.y - originY).matrixTransform(matrix);
            return { x: left + originX + transformed.x, y: top + originY + transformed.y };
          });
          addEffect({
            left: Math.min(...corners.map((point) => point.x)), right: Math.max(...corners.map((point) => point.x)),
            top: Math.min(...corners.map((point) => point.y)), bottom: Math.max(...corners.map((point) => point.y)),
          }, el, "pseudo");
        }
      }
      if (near && !intersects(bounds)) continue;
      const fill = alpha(style.backgroundColor) > 0.05 && style.backgroundColor !== getComputedStyle(el.parentElement!).backgroundColor;
      const background = fill || style.backgroundImage !== "none";
      const borders = bordersOf(style);
      if (!background && !borders.some(([, width, color]) => width > 0 && alpha(color) > 0.05)) continue;
      if (!visible(el)) continue;
      const clip = clipOf(el.parentElement!);
      const add = (raw: Item["rect"]) => {
        const rect = { left: Math.max(raw.left, clip.left), right: Math.min(raw.right, clip.right), top: Math.max(raw.top, clip.top), bottom: Math.min(raw.bottom, clip.bottom) };
        if (rect.right - rect.left > 0.5 && rect.bottom - rect.top > 0.5) items.push({ kind: "surface", el, block: blockOf(el), section: sectionOf(el), rect, raw, cover: coverOf(el) });
      };
      for (const box of style.display === "inline" ? el.getClientRects() : [rectOf(el)]) {
        if (box.width <= 0.5 || box.height <= 0.5) continue;
        const clips = style.backgroundClip.split(",").map((clip) => clip.trim());
        const usedClips = style.backgroundImage === "none" ? clips.slice(-1) : clips;
        const paddingBox = usedClips.every((clip) => clip === "padding-box" || clip === "content-box");
        const contentBox = usedClips.every((clip) => clip === "content-box");
        if (background) add({
          left: box.left + (paddingBox ? parseFloat(style.borderLeftWidth) : 0) + (contentBox ? parseFloat(style.paddingLeft) : 0),
          right: box.right - (paddingBox ? parseFloat(style.borderRightWidth) : 0) - (contentBox ? parseFloat(style.paddingRight) : 0),
          top: box.top + (paddingBox ? parseFloat(style.borderTopWidth) : 0) + (contentBox ? parseFloat(style.paddingTop) : 0),
          bottom: box.bottom - (paddingBox ? parseFloat(style.borderBottomWidth) : 0) - (contentBox ? parseFloat(style.paddingBottom) : 0),
        });
        if (!background || paddingBox) for (const [side, width, color] of borders) {
          if (width <= 0 || alpha(color) <= 0.05) continue;
          add(borderRect(box, side, width));
        }
      }
    }
    return items;
  };
  const related = (a: Element, b: Element) => a === b || a.contains(b) || b.contains(a);
  const sliderParts = (indicator: Element, thumb: Element) => {
    const control = indicator.closest("[data-ouro-slider-control]");
    return indicator.hasAttribute("data-ouro-slider-indicator") && thumb.hasAttribute("data-ouro-slider-thumb") &&
      control !== null && control === thumb.closest("[data-ouro-slider-control]");
  };
  const timeGridOverlay = (slot: Element, line: Element) => {
    const grid = slot.closest('[data-ouro="time-grid"]');
    const marker = line.closest('[data-slot="time-grid-line"], [data-ouro-time-grid-now]');
    if (!grid || !marker || grid !== marker.closest('[data-ouro="time-grid"]')) return false;
    if (slot.hasAttribute("data-ouro-time-grid-slot")) return line === marker;
    const day = slot.closest("[data-ouro-time-grid-day]");
    return slot.hasAttribute("data-ouro-time-grid-bar") && Boolean(slot.closest("[data-ouro-event-key][data-background]")) &&
      Boolean(slot.closest("[data-ouro-time-grid-background]")) && day !== null && day === marker.closest("[data-ouro-time-grid-day]");
  };
  const adjoiningNowLines = (a: Element, b: Element) => {
    const first = a.closest("[data-ouro-time-grid-now]");
    const second = b.closest("[data-ouro-time-grid-now]");
    const grid = first?.closest('[data-ouro="time-grid"]');
    return Boolean(first && second && first !== second && grid && grid === second.closest('[data-ouro="time-grid"]'));
  };
  const stackedAvatars = (a: Item, b: Item) => {
    if (a.kind === "text" || b.kind === "text") return false;
    const first = a.el.closest('[data-ouro="avatar"]');
    const second = b.el.closest('[data-ouro="avatar"]');
    if (!first || !second || first === second || !first.parentElement || first.parentElement !== second.parentElement ||
      !/flex/.test(getComputedStyle(first.parentElement).display)) return false;
    return [first, second].some((avatar) => {
      const style = getComputedStyle(avatar);
      return [style.marginLeft, style.marginRight, style.marginTop, style.marginBottom].some((value) => parseFloat(value) < 0);
    });
  };
  const stacks = new Map<Element, { element: Element; level: number }[]>();
  const stackOf = (element: Element) => {
    const cached = stacks.get(element);
    if (cached) return cached;
    const stack: { element: Element; level: number }[] = [];
    for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      const parentDisplay = node.parentElement ? getComputedStyle(node.parentElement).display : "";
      const numbered = style.zIndex !== "auto" && (style.position !== "static" || /flex|grid/.test(parentDisplay));
      if (numbered || /fixed|sticky/.test(style.position) || Number(style.opacity) < 1 || style.transform !== "none" ||
        style.filter !== "none" || style.backdropFilter !== "none" || style.isolation === "isolate" ||
        style.mixBlendMode !== "normal" || style.perspective !== "none" || style.clipPath !== "none" ||
        style.maskImage !== "none" || /\b(paint|layout|strict|content)\b/.test(style.contain)) {
        stack.unshift({ element: node, level: numbered ? Number(style.zIndex) : 0 });
      }
    }
    stacks.set(element, stack);
    return stack;
  };
  const behind = (a: Element, b: Element) => {
    const first = stackOf(a);
    const second = stackOf(b);
    let shared = 0;
    while (shared < first.length && shared < second.length && first[shared]!.element === second[shared]!.element) shared++;
    const aLevel = first[shared]?.level ?? 0;
    const bLevel = second[shared]?.level ?? 0;
    return aLevel < bLevel;
  };
  const behindPseudo = (a: Element, owner: Element, level: number) => {
    const first = stackOf(a);
    const second = stackOf(owner);
    let shared = 0;
    while (shared < first.length && shared < second.length && first[shared]!.element === second[shared]!.element) shared++;
    return (first[shared]?.level ?? 0) < (second[shared]?.level ?? level);
  };
  const behindPositioned = (a: Element, b: Element) => {
    let common: Element | null = a;
    while (common && !common.contains(b)) common = common.parentElement;
    if (!common) return false;
    const positioned = (el: Element) => {
      for (let node: Element | null = el; node && node !== common; node = node.parentElement) {
        if (getComputedStyle(node).position !== "static") return true;
      }
      return stackOf(el).some(({ element }) => element !== common && common!.contains(element));
    };
    return !positioned(a) && positioned(b);
  };
  const inFront = (a: Element, b: Element) => {
    if (behind(b, a)) return true;
    if (behind(a, b)) return false;
    if (behindPositioned(b, a)) return true;
    if (behindPositioned(a, b)) return false;
    return Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  const floatingSibling = (foreground: Element, background: Element) => {
    const control = foreground.closest('button, a[href], [role="button"]');
    if (!control || control.parentElement !== background.parentElement ||
      !/^(absolute|fixed)$/.test(getComputedStyle(control).position) || !inFront(control, background)) return false;
    const a = rectOf(control);
    const b = rectOf(background);
    return a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
  };
  const steppedEvents = (a: Item, b: Item) => {
    const first = a.el.closest("[data-ouro-event-key]");
    const second = b.el.closest("[data-ouro-event-key]");
    const firstRow = first?.closest("li");
    const secondRow = second?.closest("li");
    if (!first || !second || !firstRow || !secondRow || firstRow === secondRow || firstRow.parentElement !== secondRow.parentElement ||
      !first.closest('[data-ouro="time-grid"]') || first.closest('[data-ouro="time-grid"]') !== second.closest('[data-ouro="time-grid"]') ||
      !(firstRow.style.getPropertyValue("--ouro-time-grid-cover") || secondRow.style.getPropertyValue("--ouro-time-grid-cover"))) return false;
    if (a.kind === "surface" && b.kind === "surface") return a.el === first && b.el === second;
    if (a.kind !== "text" || b.kind !== "surface" || b.el !== second || !inFront(first, second)) return false;
    const box = rectOf(first);
    return a.rect.left >= box.left && a.rect.right <= box.right && a.rect.top >= box.top && a.rect.bottom <= box.bottom;
  };
  const separateCovers = (a: Item, b: Item, partialOverlap = true) => {
    if (a.cover === b.cover) return false;
    const covers = (item: Item, other: Item) => {
      const cover = item.cover;
      if (!cover || cover.contains(other.el) || inFront(other.el, cover)) return false;
      const sticky = partialCovers.get(cover);
      if (!sticky) return true;
      if (sticky.contains(other.el)) return false;
      const box = rectOf(cover);
      const contains = (rect: Item["rect"]) => rect.left >= box.left && rect.right <= box.right && rect.top >= box.top && rect.bottom <= box.bottom;
      const overlaps = item.rect.left < other.rect.right && other.rect.left < item.rect.right &&
        item.rect.top < other.rect.bottom && other.rect.top < item.rect.bottom;
      return contains(other.rect) || (partialOverlap && contains(item.rect) && overlaps);
    };
    return covers(a, b) || covers(b, a);
  };
  // An opaque control or status floating over a scroller is a separate layer, like the floating panels in coverOf.
  const floatingOverScroll = (floating: Element, content: Element, controlsOnly = false) => {
    const control = floating.closest('button, a[href], [role="button"]');
    if (controlsOnly && !control) return false;
    let plate: Element | null = control ?? floating;
    if (control && !backing(control)) return false;
    while (plate && !backing(plate)) plate = plate.parentElement;
    if (!plate) return false;
    let common: Element | null = plate;
    while (common && !common.contains(content)) common = common.parentElement;
    if (!common || common === plate) return false;
    let layer: Element | null = plate;
    while (layer !== common) {
      const style = getComputedStyle(layer!);
      if (/absolute|fixed/.test(style.position) && style.pointerEvents === "none") break;
      layer = layer!.parentElement;
    }
    if (layer === common) return false;
    let scroller: Element | null = content;
    while (scroller !== common) {
      const style = getComputedStyle(scroller!);
      if ((/auto|scroll/.test(style.overflowX) && scroller!.scrollWidth > scroller!.clientWidth) ||
        (/auto|scroll/.test(style.overflowY) && scroller!.scrollHeight > scroller!.clientHeight)) break;
      scroller = scroller!.parentElement;
    }
    if (scroller === common) return false;
    if (behind(content, plate)) return true;
    const first = stackOf(content);
    const second = stackOf(plate);
    let shared = 0;
    while (shared < first.length && shared < second.length && first[shared]!.element === second[shared]!.element) shared++;
    return (first[shared]?.level ?? 0) === (second[shared]?.level ?? 0) &&
      Boolean(scroller!.compareDocumentPosition(layer!) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  const sameProse = (a: Item, b: Item) => {
    if (a.kind === "image" || b.kind === "image" || (a.kind === "surface" && a.el === a.block) || (b.kind === "surface" && b.el === b.block) ||
      a.block !== b.block || /flex|grid/.test(getComputedStyle(a.block).display)) return false;
    for (const item of [a, b]) for (let node: Element | null = item.el; node && node !== item.block; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/absolute|fixed|sticky/.test(style.position) || style.transform !== "none" ||
        (style.position === "relative" && [style.top, style.right, style.bottom, style.left].some((side) => side !== "auto" && side !== "0px"))) return false;
    }
    return true;
  };
  // Whether text sits on a backing of its own over a picture, as a label's chip does: a box between the text and the
  // picture with a nearly opaque fill, or a glass scrim, a fill of 60% or more with the picture blurred behind it. Such a
  // label reads, whatever is under it. The box is around the text, or a layer of its own painted between the two where
  // they meet, as a card's glass band lies under its title.
  const backing = (node: Element, translucent = false) => {
    const style = getComputedStyle(node);
    // A colour's channels and alpha, including color(profile r g b / a).
    const [, , , alpha = "1"] = style.backgroundColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
    return Number(alpha) >= 0.9 || (Number(alpha) >= 0.6 && (translucent || /blur\(/.test(style.backdropFilter)));
  };
  const backed = (text: Item, picture: Item, translucent = false) => {
    if (text.kind === "surface" && ((!text.el.textContent?.trim() && !text.el.querySelector("img, svg, input, button")) ||
      !inFront(text.el, picture.el))) return false;
    for (let node: Element | null = text.el; node && !node.contains(picture.el); node = node.parentElement) if (backing(node, translucent)) return true;
    // Where the two meet on the screen; a layer counts only where it covers all of that.
    const left = Math.max(text.rect.left, picture.rect.left, 0);
    const right = Math.min(text.rect.right, picture.rect.right, innerWidth);
    const top = Math.max(text.rect.top, picture.rect.top, 0);
    const bottom = Math.min(text.rect.bottom, picture.rect.bottom, innerHeight);
    if (right <= left || bottom <= top) return false;
    // What paints there, from the top: the text and what holds it, then any layer of its own, then the picture or what
    // holds it (a picture no pointer meets is missing from the list, but what holds it is there).
    const stack = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
    const under = stack.findIndex((node) => node === picture.el || picture.el.contains(node) || node.contains(picture.el));
    return stack.slice(0, under).some((node) => {
      if (node === text.el || node.contains(text.el) || text.el.contains(node)) return false;
      const box = rectOf(node);
      return backing(node, translucent) && box.left <= left + slack && box.right >= right - slack && box.top <= top + slack && box.bottom >= bottom - slack;
    });
  };
  const markedPicture = (foreground: Item, picture: Item) => {
    const scope = foreground.el.closest('[data-ouro-allow~="overlap"][data-ouro-allow-why]');
    return Boolean(scope && reasonOf(scope, "data-ouro-allow-why") && scope.contains(picture.el) &&
      !inFront(picture.el, foreground.el) && backed(foreground, picture, true));
  };
  const pictureScrim = (foreground: Item, picture: Item) => {
    const control = picture.el.closest('button, a[href], [role="button"]');
    if (!control || foreground.el.closest('button, a[href], [role="button"]') !== control) return false;
    for (let node: Element | null = foreground.el; node && node !== control; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (!/absolute|fixed/.test(style.position) || style.pointerEvents !== "none" || transparentColor(style.backgroundColor) ||
        !inFront(node, picture.el)) continue;
      const box = rectOf(node);
      if (box.left <= picture.rect.left + 0.5 && box.right >= picture.rect.right - 0.5 &&
        box.top <= picture.rect.top + 0.5 && box.bottom >= picture.rect.bottom - 0.5) return true;
    }
    return false;
  };
  const decorativePicture = (item: Item) => item.kind === "surface" && Boolean(item.el.closest('[aria-hidden="true"]')) &&
    !item.el.textContent?.trim() && !item.el.querySelector("a[href], button, input, select, textarea, [tabindex]");
  const found = new Map<string, PageIssue>();
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ids = new Map<Element, number>();
  const idOf = (el: Element) => {
    if (!ids.has(el)) ids.set(el, ids.size + 1);
    return ids.get(el)!;
  };
  const addClearance = (a: Element, b: Element | null, kind: string, detail: string) => {
    const key = `${kind}:${idOf(a)}:${b ? idOf(b) : ""}`;
    if (found.has(key)) return;
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const ref = `o${counter.__ouroCheckRef}`;
    for (const el of b ? [a, b] : [a]) el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
    found.set(key, { ref, rule: "clearance", element: b ? `${describe(a)} × ${describe(b)}` : describe(a), detail });
  };
  const probe = document.createElement("div");
  if (clearance && !focusOnly) {
    probe.style.cssText = "position:absolute;visibility:hidden;width:calc(var(--spacing, 0.25rem) * 0.5)";
    document.body.append(probe);
  }
  const minimum = clearance ? probe.getBoundingClientRect().width : 0;
  probe.remove();
  const layeredControl = (foreground: Element, control: Element) => {
    const parent = control.parentElement;
    if (!parent || !control.matches('button, [role="button"], [role="combobox"]') ||
      !/grid/.test(getComputedStyle(parent).display)) return false;
    let layer: Element | null = foreground;
    while (layer && layer.parentElement !== parent) layer = layer.parentElement;
    if (!layer || layer === control || getComputedStyle(layer).pointerEvents !== "none" || !inFront(layer, control)) return false;
    const first = getComputedStyle(control);
    const second = getComputedStyle(layer);
    return first.gridRowStart !== "auto" && first.gridColumnStart !== "auto" &&
      first.gridRowStart === second.gridRowStart && first.gridRowEnd === second.gridRowEnd &&
      first.gridColumnStart === second.gridColumnStart && first.gridColumnEnd === second.gridColumnEnd;
  };
  const insideControl = (rect: Item["rect"], control: Element, inset: number) => {
    const box = rectOf(control);
    const style = getComputedStyle(control);
    return rect.left >= box.left + parseFloat(style.borderLeftWidth) + inset - 0.5 &&
      rect.right <= box.right - parseFloat(style.borderRightWidth) - inset + 0.5 &&
      rect.top >= box.top + parseFloat(style.borderTopWidth) + inset - 0.5 &&
      rect.bottom <= box.bottom - parseFloat(style.borderBottomWidth) - inset + 0.5;
  };
  const formDecoration = (icon: Item, control: Item) => {
    if (icon.kind !== "image" || control.kind !== "surface" || !control.el.matches("input, select, textarea") ||
      !icon.el.closest('[aria-hidden="true"]') || !inFront(icon.el, control.el)) return false;
    let layer: Element | null = icon.el;
    while (layer && layer.parentElement !== control.el.parentElement) layer = layer.parentElement;
    if (!layer || !/^(absolute|fixed)$/.test(getComputedStyle(layer).position) || getComputedStyle(icon.el).pointerEvents !== "none") return false;
    const box = rectOf(control.el);
    const style = getComputedStyle(control.el);
    const left = box.left + parseFloat(style.borderLeftWidth);
    const right = box.right - parseFloat(style.borderRightWidth);
    const top = box.top + parseFloat(style.borderTopWidth);
    const bottom = box.bottom - parseFloat(style.borderBottomWidth);
    const ink = icon.rect;
    if (ink.left < left + minimum - 0.5 || ink.right > right - minimum + 0.5 ||
      ink.top < top + minimum - 0.5 || ink.bottom > bottom - minimum + 0.5) return false;
    return ink.right <= left + parseFloat(style.paddingLeft) ||
      ink.left >= right - parseFloat(style.paddingRight) ||
      ink.bottom <= top + parseFloat(style.paddingTop) ||
      ink.top >= bottom - parseFloat(style.paddingBottom);
  };
  const mirroredHighlights = (mark: Item, control: Item) => {
    if (control.kind !== "surface" || !(control.el instanceof HTMLTextAreaElement)) return false;
    const root = control.el.parentElement;
    const layer = mark.el.closest('[data-ouro-highlights-layer][aria-hidden="true"]');
    if (!root?.hasAttribute("data-ouro-highlights") || layer?.parentElement !== root ||
      getComputedStyle(layer).pointerEvents !== "none") return false;
    const box = rectOf(control.el);
    const overlay = rectOf(layer);
    if (Math.max(Math.abs(box.left - overlay.left), Math.abs(box.right - overlay.right),
      Math.abs(box.top - overlay.top), Math.abs(box.bottom - overlay.bottom)) > 1) return false;
    const style = getComputedStyle(control.el);
    return mark.rect.left >= box.left + parseFloat(style.borderLeftWidth) + minimum - 0.5 &&
      mark.rect.right <= box.right - parseFloat(style.borderRightWidth) - minimum + 0.5 &&
      mark.rect.top >= box.top + parseFloat(style.borderTopWidth) + minimum - 0.5 &&
      mark.rect.bottom <= box.bottom - parseFloat(style.borderBottomWidth) - minimum + 0.5;
  };
  const nearbyPairs = (items: Item[], gap: number): [Item, Item][] => {
    const ordered = items.map((item, index) => ({ item, index }))
      .filter(({ item }) => item.rect.right > item.rect.left && item.rect.bottom > item.rect.top)
      .sort((a, b) => a.item.rect.top - b.item.rect.top || a.index - b.index);
    const active: typeof ordered = [];
    const pairs: [number, number][] = [];
    for (const current of ordered) {
      let keep = 0;
      for (const previous of active) if (previous.item.rect.bottom + gap > current.item.rect.top) active[keep++] = previous;
      active.length = keep;
      for (const previous of active) {
        if (previous.item.rect.right + gap <= current.item.rect.left || current.item.rect.right + gap <= previous.item.rect.left) continue;
        pairs.push(previous.index < current.index ? [previous.index, current.index] : [current.index, previous.index]);
      }
      active.push(current);
    }
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return pairs.map(([a, b]) => [items[a]!, items[b]!]);
  };
  const total = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const step = Math.max(200, Math.floor(innerHeight * 0.8));
  const positions: number[] = [];
  if (currentOnly) positions.push(scrollY);
  else for (let y = 0; y < total && positions.length < maxSteps; y += step) positions.push(y);
  const wrappedAway = (item: Item) => {
    for (let child: Element | null = item.el; child?.parentElement && child.parentElement !== document.body; child = child.parentElement) {
      const parent: Element = child.parentElement;
      const style = getComputedStyle(parent);
      if (style.display !== "flex" || style.flexDirection !== "row" || style.flexWrap !== "wrap" ||
        !/^(hidden|clip)$/.test(style.overflowY) || parent.children.length !== 2 || parent.lastElementChild !== child) continue;
      const first = parent.firstElementChild!;
      const firstBox = rectOf(first);
      const clip = rectOf(parent);
      const line = rectOf(child);
      if (!first.textContent?.trim() && firstBox.width <= 0.5 && Math.abs(firstBox.height - clip.height) <= 1 &&
        firstBox.top >= clip.top - 0.5 && firstBox.bottom <= clip.bottom + 0.5 &&
        getComputedStyle(child).whiteSpace === "nowrap" && line.width > clip.width &&
        line.height <= clip.height + 1 && line.top >= clip.bottom - 0.5 && item.raw.top >= clip.bottom - 0.5) return true;
    }
    return false;
  };
  const original = scrollY;
  for (const y of positions) {
    if (!currentOnly) window.scrollTo({ top: y, behavior: "instant" });
    boxes = new WeakMap();
    visibility = new WeakMap();
    ancestorVisibility = new WeakMap();
    clips = new WeakMap();
    covers = new WeakMap();
    blocks = new WeakMap();
    sections = new WeakMap();
    const items = (focusOnly ? [] : collect()).filter((item) => {
      const box = clearance && item.kind === "text" ? item.raw : item.rect;
      return currentOnly || (box.bottom > 0 && box.top < innerHeight);
    });
    if (clearance) {
      if (!focusOnly) for (const item of items) {
        if (item.kind !== "text" || item.block === document.body) continue;
        const style = getComputedStyle(item.block);
        const box = rectOf(item.block);
        const outerClip = clipOf(item.block.parentElement ?? item.block);
        if (item.el.closest("[inert]") && (box.right <= outerClip.left || box.left >= outerClip.right || box.bottom <= outerClip.top || box.top >= outerClip.bottom)) continue;
        let intentional = false;
        let allowedClip = false;
        const remaining = { ...item.raw };
        let clippedX = 0;
        let clippedY = 0;
        if (item.placeholder) {
          clippedX = Math.min(remaining.right - remaining.left, Math.max(0, item.placeholder.left - remaining.left, remaining.right - item.placeholder.right));
          clippedY = Math.min(remaining.bottom - remaining.top, Math.max(0, item.placeholder.top - remaining.top, remaining.bottom - item.placeholder.bottom));
          remaining.left = Math.max(remaining.left, item.placeholder.left);
          remaining.right = Math.min(remaining.right, item.placeholder.right);
          remaining.top = Math.max(remaining.top, item.placeholder.top);
          remaining.bottom = Math.min(remaining.bottom, item.placeholder.bottom);
        }
        for (let node: Element | null = item.el; node && node !== document.body; node = node.parentElement) {
          const s = getComputedStyle(node);
          const box = rectOf(node);
          if (s.overflowX !== "visible") {
            const cut = Math.min(remaining.right - remaining.left, Math.max(box.left - remaining.left, remaining.right - box.right, 0));
            if (!(/auto|scroll/.test(s.overflowX) && node.scrollWidth > node.clientWidth + 1)) clippedX = Math.max(clippedX, cut);
            remaining.left = Math.max(remaining.left, box.left);
            remaining.right = Math.min(remaining.right, box.right);
          }
          if (s.overflowY !== "visible") {
            const cut = Math.min(remaining.bottom - remaining.top, Math.max(box.top - remaining.top, remaining.bottom - box.bottom, 0));
            if (!(/auto|scroll/.test(s.overflowY) && node.scrollHeight > node.clientHeight + 1)) clippedY = Math.max(clippedY, cut);
            remaining.top = Math.max(remaining.top, box.top);
            remaining.bottom = Math.min(remaining.bottom, box.bottom);
          }
          intentional ||= s.textOverflow === "ellipsis" || !["", "none"].includes(s.getPropertyValue("-webkit-line-clamp"));
          allowedClip ||= reasonOf(node, "data-ouro-allow").split(/\s+/).includes("clipped-text") && Boolean(reasonOf(node, "data-ouro-allow-why"));
        }
        const ink = allowedClip ? item.rect : item.raw;
        const across = /auto|scroll/.test(style.overflowX) && item.block.scrollWidth > item.block.clientWidth ? 0 : Math.max(box.left - ink.left, ink.right - box.right);
        const down = /auto|scroll/.test(style.overflowY) && item.block.scrollHeight > item.block.clientHeight ? 0 : Math.max(box.top - ink.top, ink.bottom - box.bottom);
        const spill = Math.max(across, down);
        const clipped = Math.max(clippedX, clippedY);
        if (!intentional && !allowedClip && clipped > 1) {
          if (!wrappedAway(item)) addClearance(item.el, null, "clip", `${item.placeholder ? "placeholder" : "text"} is clipped by ${Math.round(clipped * 10) / 10}px; increase its clipping box or fit the text`);
        } else if (!intentional && ink.right > ink.left && ink.bottom > ink.top && spill > 1) addClearance(item.el, null, "spill", `text paints ${Math.round(spill * 10) / 10}px outside its box; increase the box or fit the text`);
      }
      const groups = '[role=tablist], [data-ouro="toggle-group"], [data-ouro="button-group"], [data-ouro="segmented-control"], [data-ouro="tabs"], [data-ouro="pagination"], [data-ouro="otp-field"], [data-ouro="avatar-group"], [data-ouro="avatar"][data-shape="group"]';
      if (!focusOnly) for (const [a, b] of nearbyPairs(items, minimum)) {
          if (a.kind === "effect" || b.kind === "effect") continue;
          if (related(a.el, b.el) || sameProse(a, b) || separateCovers(a, b) || stackedAvatars(a, b) ||
            floatingOverScroll(a.el, b.el) || floatingOverScroll(b.el, a.el)) continue;
          if (a.kind === "surface" && b.kind === "surface" &&
            (sliderParts(a.el, b.el) || sliderParts(b.el, a.el) || timeGridOverlay(a.el, b.el) || timeGridOverlay(b.el, a.el) || adjoiningNowLines(a.el, b.el))) continue;
          let joined = false;
          for (let group = a.el.closest(groups); group; group = group.parentElement?.closest(groups) ?? null) {
            if (!group.contains(b.el)) continue;
            if ((a.kind === "surface" && b.kind === "surface") ||
              (group.matches('[data-ouro="avatar-group"], [data-ouro="avatar"][data-shape="group"]') && a.kind !== "text" && b.kind !== "text")) joined = true;
          }
          if (joined) continue;
          const x = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (x > 0 && h > 0 && (steppedEvents(a, b) || steppedEvents(b, a))) continue;
          if (x > 0 && h > 0 && (markedOverlay(a.el, b.el) || markedOverlay(b.el, a.el))) continue;
          if (a.kind === "surface" && b.kind === "surface" && (x <= 0 || h <= 0) &&
            getComputedStyle(a.el).display !== "inline" && getComputedStyle(b.el).display !== "inline") continue;
          const gap = Math.hypot(Math.max(0, -x), Math.max(0, -h));
          if (gap >= minimum) continue;
          if ((a.kind === "surface" && layeredControl(b.el, a.el) && insideControl(b.rect, a.el, minimum)) ||
            (b.kind === "surface" && layeredControl(a.el, b.el) && insideControl(a.rect, b.el, minimum))) continue;
          if ((a.kind === "surface" && floatingSibling(b.el, a.el)) ||
            (b.kind === "surface" && floatingSibling(a.el, b.el))) continue;
          if ((a.kind === "surface" && b.kind !== "surface" && behind(a.el, b.el)) ||
            (b.kind === "surface" && a.kind !== "surface" && behind(b.el, a.el))) continue;
          if ((a.kind === "image" && insideSvgHole(a, b.rect, minimum)) ||
            (b.kind === "image" && insideSvgHole(b, a.rect, minimum))) continue;
          if (formDecoration(a, b) || formDecoration(b, a)) continue;
          if (mirroredHighlights(a, b) || mirroredHighlights(b, a)) continue;
          if ((a.kind === "image" && (backed(b, a) || markedPicture(b, a) || pictureScrim(b, a))) ||
            (b.kind === "image" && (backed(a, b) || markedPicture(a, b) || pictureScrim(a, b)))) continue;
          if ((decorativePicture(a) && !inFront(a.el, b.el) && backed(b, a, true)) ||
            (decorativePicture(b) && !inFront(b.el, a.el) && backed(a, b, true))) continue;
          if (clippedAvatarPresence(a, b) || clippedAvatarPresence(b, a)) continue;
          const overlap = Math.round(Math.min(x, h) * 10) / 10;
          const detail = x > 0 && h > 0 && overlap > 0
            ? `paint overlaps by ${overlap}px; move the elements apart and leave at least ${Math.round(minimum * 10) / 10}px`
            : `${Math.round(gap * 10) / 10}px apart; leave at least ${Math.round(minimum * 10) / 10}px, the theme's smallest spacing step`;
          addClearance(a.el, b.el, "pair", detail);
      }
      const active = document.activeElement;
      if (active && active !== document.body && active.matches(":focus-visible")) {
        const capture = (window as unknown as { __ouroCheckFocusRings?: FocusRingBaseline }).__ouroCheckFocusRings;
        const baseline = capture?.control.contains(active) ? capture.looks : undefined;
        const owners = [active, ...(baseline ? active.querySelectorAll("*") : [])];
        const activeBox = rectOf(active);
        for (const sibling of baseline ? active.parentElement?.children ?? [] : []) {
          if (sibling === active || !visible(sibling) || !/absolute|fixed/.test(getComputedStyle(sibling).position)) continue;
          const box = rectOf(sibling);
          if (box.left <= activeBox.left + 1 && box.right >= activeBox.right - 1 && box.top <= activeBox.top + 1 && box.bottom >= activeBox.bottom - 1) owners.push(sibling);
        }
        if (baseline) for (let node = active.parentElement; node && node !== document.body; node = node.parentElement) owners.push(node);
        for (const owner of owners) {
          if (!visible(owner)) continue;
          const ownerBox = rectOf(owner);
          const ownerCover = coverOf(owner);
          const visibleColor = (color: string) => !transparentColor(color);
          const ownerStyle = getComputedStyle(owner);
          const pseudoParts: { index: number; pseudo: string; style: CSSStyleDeclaration; box: Item["rect"]; level: number | undefined }[] = [];
          for (const [index, pseudo] of ["::before", "::after"].entries()) {
            const style = getComputedStyle(owner, pseudo);
            if (style.content === "none" || style.content === "normal" || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0.05 || style.position !== "absolute") continue;
            let containing: Element | null = owner;
            while (containing && getComputedStyle(containing).position === "static") containing = containing.parentElement;
            if (!containing) continue;
            const parent = rectOf(containing);
            const left = parent.left + containing.clientLeft + (parseFloat(style.left) || 0);
            const top = parent.top + containing.clientTop + (parseFloat(style.top) || 0);
            const extraX = style.boxSizing === "border-box" ? 0 : parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
            const extraY = style.boxSizing === "border-box" ? 0 : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
            const box = { left, top, right: left + parseFloat(style.width) + extraX, bottom: top + parseFloat(style.height) + extraY };
            if (box.left > ownerBox.left + 1 || box.right < ownerBox.right - 1 || box.top > ownerBox.top + 1 || box.bottom < ownerBox.bottom - 1) continue;
            pseudoParts.push({ index, pseudo, style, box, level: style.zIndex === "auto" ? undefined : Number(style.zIndex) });
          }
          const ringBands = (inner: Item["rect"], outer: Item["rect"]) => [
              { left: outer.left, right: outer.right, top: outer.top, bottom: inner.top },
              { left: outer.left, right: outer.right, top: inner.bottom, bottom: outer.bottom },
              { left: outer.left, right: inner.left, top: inner.top, bottom: inner.bottom },
              { left: inner.right, right: outer.right, top: inner.top, bottom: inner.bottom },
          ];
          const intersection = (a: Item["rect"], b: Item["rect"]) => ({
            left: Math.max(a.left, b.left), right: Math.min(a.right, b.right),
            top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom),
          });
          type Radius = { x: number; y: number };
          const normalizeRadii = (radii: Radius[], box: Item["rect"]) => {
            const [tl, tr, br, bl] = radii;
            const factor = Math.min(1, ...[
              [tl!.x + tr!.x, box.right - box.left], [bl!.x + br!.x, box.right - box.left],
              [tl!.y + bl!.y, box.bottom - box.top], [tr!.y + br!.y, box.bottom - box.top],
            ].map(([sum = 0, size = 0]) => sum ? Math.max(0, size) / sum : 1));
            return radii.map(({ x, y }) => ({ x: x * factor, y: y * factor }));
          };
          const radiiOf = (style: CSSStyleDeclaration, box: Item["rect"], scaleX = 1, scaleY = 1) => {
            const radius = (value: string) => {
              const [x = "0", y = x] = value.match(/calc\([^)]*\)|[^\s]+/g) ?? [];
              const length = (part: string, size: number, scale: number) => {
                const terms = [...part.matchAll(/([+-]?)\s*(\d*\.?\d+)(px|%)/g)];
                return Math.max(0, terms.reduce((total, [, sign, number, unit]) =>
                  total + (sign === "-" ? -1 : 1) * Number(number) * (unit === "%" ? size / 100 : scale), 0));
              };
              return { x: length(x, box.right - box.left, scaleX), y: length(y, box.bottom - box.top, scaleY) };
            };
            return normalizeRadii([
              radius(style.borderTopLeftRadius), radius(style.borderTopRightRadius),
              radius(style.borderBottomRightRadius), radius(style.borderBottomLeftRadius),
            ], box);
          };
          const cornerShapes = (style: CSSStyleDeclaration) =>
            ["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => {
              const shape = style.getPropertyValue(`corner-${corner}-shape`).trim();
              const value = /^superellipse\(([-+\d.e]+|[-+]?infinity)\)$/.exec(shape);
              const exponent = value
                ? value[1]!.includes("infinity") ? value[1]!.startsWith("-") ? -Infinity : Infinity : Number(value[1])
                : shape === "squircle" ? 2 : shape === "bevel" ? 0 : shape === "scoop" ? -1 : shape === "square" ? Infinity : shape === "notch" ? -Infinity : 1;
              return { inverse: exponent < 0, power: 2 ** Math.abs(exponent) };
            });
          const withinShape = (x: number, y: number, bounds: Item["rect"], radii: Radius[], shapes: ReturnType<typeof cornerShapes>) => {
            if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return false;
            return radii.every(({ x: rx, y: ry }, index) => {
              if (!rx || !ry) return true;
              const dx = (index === 0 || index === 3 ? x - bounds.left : bounds.right - x) / rx;
              const dy = (index < 2 ? y - bounds.top : bounds.bottom - y) / ry;
              if (dx >= 1 || dy >= 1) return true;
              const { inverse, power } = shapes[index]!;
              return inverse ? dx ** power + dy ** power >= 1 : (1 - dx) ** power + (1 - dy) ** power <= 1;
            });
          };
          const coveredBy = (area: Item["rect"], masks: Item["rect"][]) => {
            let remaining = [area];
            for (const mask of masks) {
              remaining = remaining.flatMap((part) => {
                const cut = intersection(part, mask);
                if (cut.right <= cut.left || cut.bottom <= cut.top) return [part];
                return [
                  { ...part, bottom: cut.top }, { ...part, top: cut.bottom },
                  { left: part.left, right: cut.left, top: cut.top, bottom: cut.bottom },
                  { left: cut.right, right: part.right, top: cut.top, bottom: cut.bottom },
                ].filter((piece) => piece.right - piece.left > 0.5 && piece.bottom - piece.top > 0.5);
              });
            }
            return remaining.length === 0;
          };
          const ancestorBorderCrossing = (ancestor: Element, band: Item["rect"], ringClip: Item["rect"], inRing?: (x: number, y: number) => boolean) => {
            const style = getComputedStyle(ancestor);
            const borders = bordersOf(style);
            if (!borders.some(([, width, color]) => width > 0 && alpha(color) > 0.05)) return 0;
            const box = rectOf(ancestor);
            const clip = intersection(ringClip, clipOf(ancestor.parentElement ?? document.documentElement));
            const area = intersection(intersection(band, box), clip);
            if (area.right - area.left <= 0.5 || area.bottom - area.top <= 0.5) return 0;
            const scaleX = ancestor instanceof HTMLElement && ancestor.offsetWidth ? box.width / ancestor.offsetWidth : 1;
            const scaleY = ancestor instanceof HTMLElement && ancestor.offsetHeight ? box.height / ancestor.offsetHeight : 1;
            const widths = borders.map(([, width], index) => width * (index % 2 ? scaleX : scaleY));
            const [top = 0, right = 0, bottom = 0, left = 0] = widths;
            const outer = radiiOf(style, box, scaleX, scaleY);
            if (!inRing && outer.every(({ x, y }) => !x || !y)) {
              return Math.max(0, ...borders.map(([side, , color], index) => {
                if (widths[index]! <= 0 || alpha(color) <= 0.05) return 0;
                const part = intersection(area, borderRect(box, side, widths[index]!));
                return Math.max(0, Math.min(part.right - part.left, part.bottom - part.top));
              }).filter((crossing) => crossing > 0.5));
            }
            const inner = outer.map(({ x, y }, index) => ({
              x: Math.max(0, x - (index === 0 || index === 3 ? left : right)),
              y: Math.max(0, y - (index < 2 ? top : bottom)),
            }));
            const shapes = cornerShapes(style);
            const innerBox = { left: box.left + left, top: box.top + top, right: box.right - right, bottom: box.bottom - bottom };
            const columns = Math.ceil((area.right - area.left) * 2);
            const rows = Math.ceil((area.bottom - area.top) * 2);
            const dx = (area.right - area.left) / columns;
            const dy = (area.bottom - area.top) / rows;
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (let column = 0; column < columns; column++) for (let row = 0; row < rows; row++) {
              const x = area.left + (column + 0.5) * dx;
              const y = area.top + (row + 0.5) * dy;
              if ((inRing && !inRing(x, y)) || !withinShape(x, y, box, outer, shapes) ||
                (innerBox.right > innerBox.left && innerBox.bottom > innerBox.top && withinShape(x, y, innerBox, inner, shapes))) continue;
              const distance = [
                top ? (y - box.top) / top : Infinity, right ? (box.right - x) / right : Infinity,
                bottom ? (box.bottom - y) / bottom : Infinity, left ? (x - box.left) / left : Infinity,
              ];
              const side = distance.indexOf(Math.min(...distance));
              if (alpha(borders[side]![2]) <= 0.05) continue;
              minX = Math.min(minX, x); maxX = Math.max(maxX, x);
              minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
            return minX === Infinity ? 0 : Math.min(maxX - minX + dx, maxY - minY + dy);
          };
          const checkRing = (inner: Item["rect"], outer: Item["rect"], detail: string, clipFrom: Element, style: CSSStyleDeclaration, box: Item["rect"], pseudoLevel?: number, copyable = false) => {
            const clip = clipOf(clipFrom);
            const bands = ringBands(inner, outer);
            const scaleX = style === ownerStyle && owner instanceof HTMLElement && owner.offsetWidth ? (box.right - box.left) / owner.offsetWidth : 1;
            const scaleY = style === ownerStyle && owner instanceof HTMLElement && owner.offsetHeight ? (box.bottom - box.top) / owner.offsetHeight : 1;
            const radii = radiiOf(style, box, scaleX, scaleY);
            const shapes = cornerShapes(style);
            const curved = radii.some(({ x, y }, index) => x > 0 && y > 0 && (shapes[index]!.inverse || shapes[index]!.power !== Infinity));
            const adjusted = (bounds: Item["rect"]) => normalizeRadii(radii.map(({ x, y }, index) => ({
              x: x && y ? Math.max(0, x + (index === 0 || index === 3 ? box.left - bounds.left : bounds.right - box.right)) : 0,
              y: x && y ? Math.max(0, y + (index < 2 ? box.top - bounds.top : bounds.bottom - box.bottom)) : 0,
            })), bounds);
            const innerRadii = adjusted(inner);
            const outerRadii = adjusted(outer);
            const inRing = curved ? (x: number, y: number) =>
              withinShape(x, y, outer, outerRadii, shapes) && !withinShape(x, y, inner, innerRadii, shapes) : undefined;
            if (inRing) {
              const [tl, tr, br, bl] = outerRadii;
              bands.push(
                { left: outer.left, right: outer.left + tl!.x, top: outer.top, bottom: outer.top + tl!.y },
                { left: outer.right - tr!.x, right: outer.right, top: outer.top, bottom: outer.top + tr!.y },
                { left: outer.right - br!.x, right: outer.right, top: outer.bottom - br!.y, bottom: outer.bottom },
                { left: outer.left, right: outer.left + bl!.x, top: outer.bottom - bl!.y, bottom: outer.bottom },
              );
            }
            const measure = (area: Item["rect"], paint?: (x: number, y: number) => boolean) => {
              if (!inRing && !paint) return Math.min(area.right - area.left, area.bottom - area.top);
              const columns = Math.ceil((area.right - area.left) * 2);
              const rows = Math.ceil((area.bottom - area.top) * 2);
              const dx = (area.right - area.left) / columns;
              const dy = (area.bottom - area.top) / rows;
              let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
              for (let column = 0; column < columns; column++) for (let row = 0; row < rows; row++) {
                const x = area.left + (column + 0.5) * dx;
                const y = area.top + (row + 0.5) * dy;
                if ((inRing && !inRing(x, y)) || (paint && !paint(x, y))) continue;
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
              }
              return minX === Infinity ? 0 : Math.min(maxX - minX + dx, maxY - minY + dy);
            };
            const surfaceShape = (item: Item) => {
              if (item.kind !== "surface" || item.el.getClientRects().length !== 1) return undefined;
              const masks: { box: Item["rect"]; radii: Radius[]; shapes: ReturnType<typeof cornerShapes> }[] = [];
              for (let node: Element | null = item.el; node && node !== document.documentElement; node = node.parentElement) {
                const style = getComputedStyle(node);
                if (style.transform !== "none" || !["", "none"].includes(style.rotate) ||
                  !["", "none"].includes(style.scale) || style.perspective !== "none") return undefined;
                if (node !== item.el && (style.overflowX === "visible" || style.overflowY === "visible")) continue;
                const box = rectOf(node);
                const scaleX = node instanceof HTMLElement && node.offsetWidth ? box.width / node.offsetWidth : 1;
                const scaleY = node instanceof HTMLElement && node.offsetHeight ? box.height / node.offsetHeight : 1;
                let radii = radiiOf(style, box, scaleX, scaleY);
                if (!radii.some(({ x, y }) => x > 0 && y > 0)) continue;
                let bounds: Item["rect"] = box;
                if (node !== item.el) {
                  const top = parseFloat(style.borderTopWidth) * scaleY;
                  const right = parseFloat(style.borderRightWidth) * scaleX;
                  const bottom = parseFloat(style.borderBottomWidth) * scaleY;
                  const left = parseFloat(style.borderLeftWidth) * scaleX;
                  bounds = { left: box.left + left, top: box.top + top, right: box.right - right, bottom: box.bottom - bottom };
                  radii = normalizeRadii(radii.map(({ x, y }, index) => ({
                    x: Math.max(0, x - (index === 0 || index === 3 ? left : right)),
                    y: Math.max(0, y - (index < 2 ? top : bottom)),
                  })), bounds);
                }
                masks.push({ box: bounds, radii, shapes: cornerShapes(style) });
              }
              return masks.length ? (x: number, y: number) =>
                masks.every(({ box, radii, shapes }) => withinShape(x, y, box, radii, shapes)) : undefined;
            };
            for (let ancestor = owner.parentElement; ancestor; ancestor = ancestor.parentElement) {
              if (!visible(ancestor)) continue;
              const crossing = Math.max(0, ...bands.map((band) => ancestorBorderCrossing(ancestor, band, clip, inRing)));
              if (crossing > 0.5) {
                addClearance(ancestor, owner, "ring", `paint crosses the focus ring's ${detail} by ${Math.round(crossing * 10) / 10}px; move it clear of the ring`);
              }
            }
            for (const item of focusOnly ? collect(outer) : items) {
              if (item.rect.right <= item.rect.left || item.rect.bottom <= item.rect.top) continue;
              const areas = bands.map((band) => intersection(intersection(band, item.rect), clip))
                .filter((area) => area.right - area.left > 0.5 && area.bottom - area.top > 0.5);
              if (!areas.length) continue;
              const paint = surfaceShape(item);
              const measured = areas.map((area) => ({ area, crossing: measure(area, paint) }))
                .filter(({ crossing }) => crossing > 0.5);
              const crossings = measured.map(({ area }) => area);
              const crossing = Math.max(0, ...measured.map(({ crossing }) => crossing));
              if (!crossing) continue;
              if ((item.el === owner && item.kind !== "text") || (item.kind !== "text" && item.el !== owner && item.el.contains(owner)) ||
                separateCovers(item, { kind: "surface", el: owner, block: owner, section: sectionOf(owner), rect: ownerBox, raw: ownerBox, cover: ownerCover }, false)) continue;
              if (item.kind === "surface" && layeredControl(owner, item.el) && insideControl(outer, item.el, 0) &&
                bands.every((band) => ancestorBorderCrossing(item.el, band, clip, inRing) <= 0.5)) continue;
              if (behind(item.el, owner) || (pseudoLevel !== undefined && behindPseudo(item.el, owner, pseudoLevel)) ||
                ((item.kind === "surface" || item.kind === "image" || item.effect === "shadow") && behindPositioned(item.el, owner)) ||
                (item.kind === "surface" && floatingSibling(owner, item.el)) ||
                floatingOverScroll(item.el, owner, true) || floatingOverScroll(owner, item.el, true)) continue;
              if (owner.parentElement === active.parentElement && active.contains(item.el) &&
                (active.compareDocumentPosition(owner) & Node.DOCUMENT_POSITION_FOLLOWING) && !behind(owner, item.el)) continue;
              if (item.kind === "image" && bands.every((band) => insideSvgHole(item, band, 0))) continue;
              if (item.effect === "shadow" && owner.contains(item.el) && !behind(owner, item.el)) {
                const box = rectOf(item.el);
                if (box.left >= ownerBox.left - 0.5 && box.right <= ownerBox.right + 0.5 && box.top >= ownerBox.top - 0.5 && box.bottom <= ownerBox.bottom + 0.5) continue;
              }
              if (item.kind === "image" && owner.contains(item.el) && item.rect.left >= ownerBox.left - 0.5 && item.rect.right <= ownerBox.right + 0.5 && item.rect.top >= ownerBox.top - 0.5 && item.rect.bottom <= ownerBox.bottom + 0.5) continue;
              if (copyable) {
                const masks = pseudoParts.flatMap(({ style, box, level }) => {
                  if (level === undefined || !behindPseudo(item.el, owner, level) || Number(style.opacity) < 0.99 ||
                    style.outlineStyle !== "solid" || style.transform !== "none" || !["", "none"].includes(style.translate) ||
                    !["", "none"].includes(style.rotate) || !["", "none"].includes(style.scale) ||
                    style.filter !== "none" || style.mixBlendMode !== "normal" ||
                    style.outlineStyle !== ownerStyle.outlineStyle || style.outlineWidth !== ownerStyle.outlineWidth ||
                    style.outlineColor !== ownerStyle.outlineColor || style.outlineOffset !== ownerStyle.outlineOffset) return [];
                  const [, , , alpha = "1"] = style.outlineColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
                  if (Number(alpha) < 0.99) return [];
                  const width = parseFloat(style.outlineWidth);
                  const offset = parseFloat(style.outlineOffset) || 0;
                  const inside = { left: box.left - offset, right: box.right + offset, top: box.top - offset, bottom: box.bottom + offset };
                  const outside = { left: inside.left - width, right: inside.right + width, top: inside.top - width, bottom: inside.bottom + width };
                  return ringBands(inside, outside).map((band) => intersection(band, clipOf(owner)));
                });
                if (masks.length && crossings.every((area) => coveredBy(area, masks))) continue;
              }
              addClearance(item.el, owner, "ring", `paint crosses the focus ring's ${detail} by ${Math.round(crossing * 10) / 10}px; move it clear of the ring`);
            }
          };
          const rings = (style: CSSStyleDeclaration, box: Item["rect"], before: string | undefined, clipFrom: Element, pseudoLevel?: number, isPseudo = false) => {
            const previous = before?.split("|");
            const width = parseFloat(style.outlineWidth);
            const outline = `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} ${style.outlineOffset}`;
            if (style.outlineStyle !== "none" && width > 0 && visibleColor(style.outlineColor) && (!previous || previous[0] !== outline)) {
              const offset = parseFloat(style.outlineOffset) || 0;
              const inner = { left: box.left - offset, right: box.right + offset, top: box.top - offset, bottom: box.bottom + offset };
              checkRing(inner, { left: inner.left - width, right: inner.right + width, top: inner.top - width, bottom: inner.bottom + width }, `${width}px outline`, clipFrom, style, box, pseudoLevel, !isPseudo);
            }
            const oldShadows = previous?.[1]?.split(/,(?![^()]*\))/).map((shadow) => shadow.trim()) ?? [];
            for (const shadow of style.boxShadow.split(/,(?![^()]*\))/)) {
              if (/\binset\b/.test(shadow) || oldShadows.includes(shadow.trim())) continue;
              const colors = shadow.match(/(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^)]*\)|#[0-9a-f]+/gi) ?? [];
              if (colors.length && !colors.some(visibleColor)) continue;
              const lengths = (shadow.replace(/(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^)]*\)|#[0-9a-f]+/gi, "").match(/-?(?:\d+\.?\d*|\.\d+)px/g) ?? []).map(parseFloat);
              const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
              if (spread <= 0 || blur > 0.5) continue;
              const inner = { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
              checkRing(inner, { left: inner.left - spread, right: inner.right + spread, top: inner.top - spread, bottom: inner.bottom + spread }, `${spread}px shadow`, clipFrom, style, inner, pseudoLevel);
            }
          };
          const before = baseline?.get(owner);
          rings(ownerStyle, ownerBox, before?.[0], owner.parentElement ?? owner);
          for (const { index, pseudo, style, box, level } of pseudoParts) {
            rings(style, box, before?.[index + 1], owner, level, true);
            const borders = [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].map(parseFloat);
            const colors = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor];
            const borderLook = borders.map((width, side) => `${width} ${colors[side]}`).join("|");
            const oldBorder = before?.[index + 1]?.split("|").slice(2, 6).join("|");
            if (borders.every((width) => width > 0) && colors.every(visibleColor) && borderLook !== oldBorder) {
              const [topWidth, rightWidth, bottomWidth, leftWidth] = borders;
              checkRing({ left: box.left + leftWidth!, right: box.right - rightWidth!, top: box.top + topWidth!, bottom: box.bottom - bottomWidth! }, box, `${Math.min(...borders)}px ${pseudo} border`, owner, style, box, level);
            }
          }
        }
      }
      continue;
    }
    for (const [a, b] of nearbyPairs(items, 0)) {
        if (a.kind === "image" && b.kind === "image") continue;
        const x = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (x <= slack || h <= slack) continue;
        if (a.section !== b.section || related(a.block, b.block) || related(a.el, b.el)) continue;
        if (separateCovers(a, b) || floatingOverScroll(a.el, b.el) || floatingOverScroll(b.el, a.el)) continue;
        // Text is collected before pictures, so a pair of the two is the text, then the picture.
        if (b.kind === "image" && backed(a, b)) continue;
        const element = `${describe(a.el)} × ${describe(b.el)}`;
        if (found.has(element)) continue;
        counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
        const ref = `o${counter.__ouroCheckRef}`;
        for (const el of [a.el, b.el]) el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
        found.set(element, { ref, rule: "overlap", element, detail: `${Math.round(x)}×${Math.round(h)}px at scroll ${y}` });
    }
  }
  if (!currentOnly) window.scrollTo({ top: original, behavior: "instant" });
  return [...found.values()];
}
