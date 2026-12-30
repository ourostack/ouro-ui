export { findCornerIssues, findFocusRingIssues };
export type { CornerOptions };

import type { PageIssue } from "./size-check.ts";

interface CornerOptions {
  /** The native window's corner radius in CSS pixels, when its edge is outside the page. */
  windowRadius?: number;
  /** The native window's bounds in viewport CSS pixels; defaults to the viewport itself. */
  windowBounds?: { x: number; y: number; width: number; height: number };
  /**
   * How far the native window extends beyond each viewport edge in CSS pixels.
   * @claim "How far the native window extends beyond each viewport edge" scripts/check/check-corners.test.mts verify:testExists(scripts/check/check-corners.test.mts::corners-nest resolves native window insets at each viewport size)
   */
  windowInsets?: { top: number; right: number; bottom: number; left: number };
}

// Runs in the page: the runner serializes this function into page.evaluate.
function findCornerIssues({ windowRadius, windowBounds, windowInsets }: CornerOptions = {}): PageIssue[] {
  if (windowRadius !== undefined && (!Number.isFinite(windowRadius) || windowRadius < 0)) {
    throw new Error("windowRadius takes a non-negative number of CSS pixels");
  }
  if ((windowBounds !== undefined || windowInsets !== undefined) && windowRadius === undefined) {
    throw new Error("windowBounds and windowInsets require windowRadius");
  }
  if (windowBounds !== undefined && windowInsets !== undefined) throw new Error("pass windowBounds or windowInsets, not both");
  if (windowBounds !== undefined && (
    typeof windowBounds !== "object" || windowBounds === null || Array.isArray(windowBounds) ||
    ![windowBounds.x, windowBounds.y, windowBounds.width, windowBounds.height].every(Number.isFinite) ||
    windowBounds.width <= 0 || windowBounds.height <= 0
  )) {
    throw new Error("windowBounds takes finite x and y and positive width and height in viewport CSS pixels");
  }
  if (windowInsets !== undefined && (
    typeof windowInsets !== "object" || windowInsets === null || Array.isArray(windowInsets) ||
    ![windowInsets.top, windowInsets.right, windowInsets.bottom, windowInsets.left].every((value) => Number.isFinite(value) && value >= 0)
  )) {
    throw new Error("windowInsets takes non-negative top, right, bottom and left in CSS pixels");
  }
  if (windowBounds && (windowBounds.x > 1 || windowBounds.y > 1 || windowBounds.x + windowBounds.width < innerWidth - 1 || windowBounds.y + windowBounds.height < innerHeight - 1)) {
    throw new Error("native window bounds must contain the viewport; use windowInsets for a sweep of sizes");
  }
  type CornerBox = { x: number; y: number; width: number; height: number; square: boolean };
  type Corner = { name: string; key: string; x: number; y: number; box: CornerBox; squircle: boolean; round?: boolean; continuous?: string; capsule?: boolean; cutout?: boolean; inverse?: boolean; cutoutMismatch?: boolean; clippingCorners?: Corner[] };
  type Surface = { el: Element | null; rect: DOMRect; corners: Corner[] };
  const names = [
    { name: "top left", key: "tl", property: "TopLeft", shape: "top-left" },
    { name: "top right", key: "tr", property: "TopRight", shape: "top-right" },
    { name: "bottom right", key: "br", property: "BottomRight", shape: "bottom-right" },
    { name: "bottom left", key: "bl", property: "BottomLeft", shape: "bottom-left" },
  ] as const;
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `n${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}`;
  const optedOut = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes("corners-nest") || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const visible = (el: Element) => {
    if (el.closest("[hidden], template, .visually-hidden, .sr-only, details:not([open]) > :not(summary)")) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) <= 0.05) return false;
    }
    return true;
  };
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const rgba = (colour: string) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = colour;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const paintedFill = (el: Element, s: CSSStyleDeclaration) => {
    if (s.backgroundImage !== "none") return true;
    const fill = rgba(s.backgroundColor);
    if (fill[3]! > 12) {
      let behind: number[] | undefined;
      for (let n = el.parentElement; n; n = n.parentElement) {
        const ns = getComputedStyle(n);
        if (ns.backgroundImage !== "none") return true;
        const colour = rgba(ns.backgroundColor);
        if (colour[3]! >= 250) { behind = colour; break; }
      }
      if (!behind || fill[3]! < 250 || Math.hypot(fill[0]! - behind[0]!, fill[1]! - behind[1]!, fill[2]! - behind[2]!) > 3) return true;
    }
    return false;
  };
  type Side = "Top" | "Right" | "Bottom" | "Left";
  const paintedSide = (s: CSSStyleDeclaration, side: Side) =>
    s[`border${side}Style`] !== "none" && parseFloat(s[`border${side}Width`]) > 0 && rgba(s[`border${side}Color`])[3]! > 12;
  const paintedOutline = (s: CSSStyleDeclaration) =>
    s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 && rgba(s.outlineColor)[3]! > 12;
  const shadowPaint = new Map<string, boolean>();
  const paintedShadow = ({ boxShadow }: CSSStyleDeclaration) => {
    const cached = shadowPaint.get(boxShadow);
    if (cached !== undefined) return cached;
    const painted = boxShadow.split(/,(?![^()]*\))/).some((shadow) => {
      const lengths = /-?(?:\d*\.?\d+)px/g;
      if (!shadow.match(lengths)?.some((length) => parseFloat(length) !== 0)) return false;
      const colour = shadow.replace(lengths, "").replace(/\binset\b/g, "").trim();
      return rgba(colour)[3]! > 0;
    });
    shadowPaint.set(boxShadow, painted);
    return painted;
  };
  const paintedEffect = (s: CSSStyleDeclaration) => paintedOutline(s) || paintedShadow(s);
  const paintedBox = (el: Element) => {
    const s = getComputedStyle(el);
    return paintedFill(el, s) || (["Top", "Right", "Bottom", "Left"] as const).some((side) => paintedSide(s, side)) || paintedEffect(s);
  };
  const painted = (el: Element) =>
    paintedBox(el) || el.matches("video, canvas") || (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0);
  type CornerPaint = boolean | "cross-origin" | "position";
  const imagePaint = new Map<HTMLImageElement, CornerPaint[]>();
  const imageCorners = (image: HTMLImageElement): CornerPaint[] => {
    const style = getComputedStyle(image);
    const left = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight);
    const top = parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
    const bottom = parseFloat(style.borderBottomWidth) + parseFloat(style.paddingBottom);
    const width = image.offsetWidth;
    const height = image.offsetHeight;
    const contentWidth = Math.max(0, width - left - right);
    const contentHeight = Math.max(0, height - top - bottom);
    const naturalWidth = image.naturalWidth;
    const naturalHeight = image.naturalHeight;
    const contain = Math.min(contentWidth / naturalWidth, contentHeight / naturalHeight);
    const cover = Math.max(contentWidth / naturalWidth, contentHeight / naturalHeight);
    const scale = style.objectFit === "cover" ? cover : style.objectFit === "contain" ? contain :
      style.objectFit === "scale-down" ? Math.min(1, contain) : 1;
    const drawnWidth = style.objectFit === "fill" ? contentWidth : naturalWidth * scale;
    const drawnHeight = style.objectFit === "fill" ? contentHeight : naturalHeight * scale;
    const position = document.createElement("div").style;
    position.backgroundPosition = style.objectPosition;
    const offset = (value: string, free: number): number | null => {
      if (value === "left" || value === "top") return 0;
      if (value === "right" || value === "bottom") return free;
      if (value === "center") return free / 2;
      const edge = /^(left|right|top|bottom)\s+(.+)$/.exec(value);
      if (edge) {
        const distance = offset(edge[2]!, free);
        return distance === null ? null : /right|bottom/.test(edge[1]!) ? free - distance : distance;
      }
      const expression = value.replace(/^calc\((.*)\)$/, "$1");
      const terms = expression.match(/[+-]?\s*(?:\d+\.?\d*|\.\d+)(?:px|%)/g);
      if (!terms || expression.replace(/[+-]?\s*(?:\d+\.?\d*|\.\d+)(?:px|%)/g, "").trim()) return null;
      return terms.reduce((sum, term) => sum + parseFloat(term.replace(/\s/g, "")) * (term.endsWith("%") ? free / 100 : 1), 0);
    };
    const x = offset(position.backgroundPositionX, contentWidth - drawnWidth);
    const y = offset(position.backgroundPositionY, contentHeight - drawnHeight);
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const corners: CornerPaint[] = [[0.5, 0.5], [width - 0.5, 0.5], [width - 0.5, height - 0.5], [0.5, height - 0.5]].map(([px, py]): CornerPaint => {
      const localX = px! - left;
      const localY = py! - top;
      if (localX < 0 || localY < 0 || localX >= contentWidth || localY >= contentHeight) return false;
      if (x === null || y === null) return "position";
      const sourceX = (localX - x) * naturalWidth / drawnWidth;
      const sourceY = (localY - y) * naturalHeight / drawnHeight;
      if (sourceX < 0 || sourceY < 0 || sourceX >= naturalWidth || sourceY >= naturalHeight) return false;
      try {
        pen.clearRect(0, 0, 1, 1);
        pen.drawImage(image, Math.floor(sourceX), Math.floor(sourceY), 1, 1, 0, 0, 1, 1);
        return pen.getImageData(0, 0, 1, 1).data[3]! > 12;
      } catch (error) {
        if (error instanceof DOMException && error.name === "SecurityError") return "cross-origin";
        throw error;
      }
    });
    return corners;
  };
  const paintedCorner = (surface: Surface, index: number): CornerPaint => {
    const el = surface.el;
    if (!el) return true;
    const s = getComputedStyle(el);
    const horizontal = index === 0 || index === 3 ? "Left" : "Right";
    const vertical = index < 2 ? "Top" : "Bottom";
    if (paintedFill(el, s) || paintedSide(s, horizontal) || paintedSide(s, vertical) || paintedEffect(s) || el.matches("video, canvas")) return true;
    if (!(el instanceof HTMLImageElement)) return false;
    let corners = imagePaint.get(el);
    if (!corners) {
      corners = imageCorners(el);
      imagePaint.set(el, corners);
    }
    return corners[index]!;
  };
  // Where a corner is painted, and the size that limits its radius. A wrapped element's bounding rectangle spans empty space
  // beside its lines, so its top corners are its first line's (or column's) and its bottom corners its last one's.
  // box-decoration-break: slice rounds the pieces as one box, the lines joined end to end and the columns top to bottom, which
  // leaves a line's end square where it breaks.
  const cornerBox = (rect: DOMRect, lines: DOMRect[], s: CSSStyleDeclaration, index: number): CornerBox => {
    const left = index === 0 || index === 3;
    const top = index < 2;
    const line = lines.length > 1 ? lines[top ? 0 : lines.length - 1]! : rect;
    const inline = s.display === "inline";
    const joined = (side: "width" | "height") => lines.reduce((sum, piece) => sum + piece[side], 0);
    const slice = lines.length > 1 && s.getPropertyValue("-webkit-box-decoration-break") === "slice";
    return {
      x: left ? line.left : line.right,
      y: top ? line.top : line.bottom,
      width: slice && inline ? joined("width") : line.width,
      height: slice && !inline ? joined("height") : line.height,
      square: slice && inline && (left === top) === (s.direction === "rtl"),
    };
  };
  const surface = (el: Element): Surface => {
    const rect = el.getBoundingClientRect();
    const lines = [...el.getClientRects()].filter(({ width, height }) => width > 0 && height > 0);
    const s = getComputedStyle(el);
    // Browsers disagree on the offset size of a block split across columns, so its scale is read from the nearest ancestor in one piece.
    let whole = el;
    if (lines.length > 1 && s.display !== "inline") {
      while (whole.getClientRects().length !== 1 && whole.parentElement) whole = whole.parentElement;
    }
    const html = whole as HTMLElement;
    const scaled = whole.getBoundingClientRect();
    const sx = html.offsetWidth ? scaled.width / html.offsetWidth : 1;
    const sy = html.offsetHeight ? scaled.height / html.offsetHeight : 1;
    const length = (value: string, dimension: number, scale: number) => value.endsWith("%") ? (parseFloat(value) / 100) * dimension : (parseFloat(value) || 0) * scale;
    const shadowOnly = s.boxShadow !== "none" && !paintedFill(el, s) && !paintedOutline(s) &&
      !(["Top", "Right", "Bottom", "Left"] as const).some((side) => paintedSide(s, side)) && !el.matches("img, video, canvas");
    const corners = names.map(({ name, key, property, shape }, index) => {
      const box = cornerBox(rect, lines, s, index);
      const token = `--sq-${key}`;
      let fallback = s.getPropertyValue(token).trim();
      const parent = el.parentElement;
      if (parseFloat(fallback) > 0 && parent && "style" in parent && parent.style instanceof CSSStyleDeclaration &&
        getComputedStyle(parent).getPropertyValue(token).trim() === fallback) {
        const original = parent.getAttribute("style");
        const normalized = parent.style.cssText;
        const value = parent.style.getPropertyValue(token);
        const priority = parent.style.getPropertyPriority(token);
        try {
          parent.style.setProperty(token, "0px", "important");
          if (getComputedStyle(el).getPropertyValue(token).trim() !== fallback) fallback = "";
        } finally {
          if (value) parent.style.setProperty(token, value, priority);
          else parent.style.removeProperty(token);
          if (parent.getAttribute("style") !== original && parent.style.cssText === normalized) {
            if (original === null) parent.removeAttribute("style");
            else parent.setAttribute("style", original);
          }
        }
      }
      const parts = (parseFloat(fallback) > 0 ? fallback : s[`border${property}Radius`]).trim().split(/\s+/);
      const x = length(parts[0]!, box.width, sx);
      const y = length(parts[1] ?? parts[0]!, box.height, sy);
      const native = s.getPropertyValue(`corner-${shape}-shape`).trim();
      const border = s[`border${property}Radius`].trim().split(/\s+/);
      // The fallback's rounded shadow envelope can anchor a descendant's clipping curve.
      const shadowEnvelope = shadowOnly &&
        Math.abs(length(border[0]!, box.width, sx) - x * 0.55) < 0.1 &&
        Math.abs(length(border[1] ?? border[0]!, box.height, sy) - y * 0.55) < 0.1;
      const squircle = native === "squircle" || native === "superellipse(2)" || (parseFloat(fallback) > 0 && (s.clipPath !== "none" || shadowEnvelope));
      // A curve between a circle's and a squircle's, such as Apple's continuous capsule, superellipse(1.05).
      const curve = Number(/^superellipse\((.+)\)$/.exec(native)?.[1]);
      return { name, key, x, y, box, squircle, round: !native || native === "round" || native === "superellipse(1)", continuous: curve > 1 && curve < 2 ? native : "" };
    });
    const [tl, tr, br, bl] = corners;
    return {
      el,
      rect,
      corners: corners.map((corner) => {
        const { width, height, square } = corner.box;
        const factor = square ? 0 : Math.min(1, width / Math.max(1, tl!.x + tr!.x), width / Math.max(1, bl!.x + br!.x), height / Math.max(1, tl!.y + bl!.y), height / Math.max(1, tr!.y + br!.y));
        return { ...corner, x: corner.x * factor, y: corner.y * factor, capsule: Math.min(corner.x, corner.y) * factor >= Math.min(width, height) / 2 - 0.5 };
      }),
    };
  };
  const surfaces = [document.documentElement, document.body, ...document.body.querySelectorAll("*")]
    .filter((el) => !el.closest("svg, script, style, template") && visible(el) && painted(el))
    .map(surface);
  const cutouts = surfaces.filter(({ el, corners }) => {
    const s = getComputedStyle(el!);
    return corners.some((corner) => corner.x >= 6 && corner.y >= 6) &&
      s.clipPath !== "none" && s.maskImage === "none" && s.backgroundImage === "none" &&
      Number(s.opacity) === 1 && s.filter === "none" && s.mixBlendMode === "normal" &&
      rgba(s.backgroundColor)[3] === 255;
  });
  for (const inner of surfaces) {
    if (!(inner.el instanceof HTMLElement) || !inner.corners.some((corner) => corner.x < 1 || corner.y < 1)) continue;
    for (const cutout of cutouts) {
      if (!(cutout.el instanceof HTMLElement) || !inner.el.contains(cutout.el) || inner === cutout) continue;
      if (![inner.rect.left - cutout.rect.left, inner.rect.top - cutout.rect.top, inner.rect.right - cutout.rect.right, inner.rect.bottom - cutout.rect.bottom].every((distance) => Math.abs(distance) < 0.5)) continue;
      const root = inner.el;
      const layer = cutout.el;
      const previous = [root, layer].map((el) => ({ el, style: el.getAttribute("style"), normalized: el.style.cssText, value: el.style.getPropertyValue("pointer-events"), priority: el.style.getPropertyPriority("pointer-events") }));
      try {
        root.style.setProperty("pointer-events", "auto", "important");
        layer.style.setProperty("pointer-events", "auto", "important");
        for (const [index, corner] of cutout.corners.entries()) {
          if (corner.x < 6 || corner.y < 6) continue;
          const left = index === 0 || index === 3;
          const top = index < 2;
          const point = (x: number, y: number) => document.elementsFromPoint(
            left ? inner.rect.left + x * corner.x : inner.rect.right - x * corner.x,
            top ? inner.rect.top + y * corner.y : inner.rect.bottom - y * corner.y,
          ).find((node) => root.contains(node));
          const outside = point(0.05, 0.05);
          const inside = point(0.5, 0.5);
          if (!outside || !layer.contains(outside) || !inside || layer.contains(inside) || !root.contains(inside)) continue;
          // Bracket the n=4 curve rather than trusting a radius the cutout may not draw.
          const x = 0.05;
          const edge = 1 - (1 - (1 - x) ** 4) ** 0.25;
          const tolerance = 0.75 / corner.y;
          const before = point(x, Math.max(0, edge - tolerance));
          const after = point(x, Math.min(1, edge + tolerance));
          const matches = Boolean(before && after && layer.contains(before) && !layer.contains(after) && root.contains(after));
          inner.corners[index] = { ...corner, squircle: matches, cutout: matches, cutoutMismatch: !matches };
          corner.squircle = matches;
          corner.inverse = matches;
        }
      } finally {
        for (const { el, style, normalized, value, priority } of previous) {
          if (value) el.style.setProperty("pointer-events", value, priority);
          else el.style.removeProperty("pointer-events");
          if (el.getAttribute("style") !== style && el.style.cssText === normalized) {
            if (style === null) el.removeAttribute("style");
            else el.setAttribute("style", style);
          }
        }
      }
    }
  }
  const nativeBounds = windowBounds ?? (windowInsets
    ? { x: -windowInsets.left, y: -windowInsets.top, width: innerWidth + windowInsets.left + windowInsets.right, height: innerHeight + windowInsets.top + windowInsets.bottom }
    : { x: 0, y: 0, width: innerWidth, height: innerHeight });
  const windowRect = new DOMRect(nativeBounds.x, nativeBounds.y, nativeBounds.width, nativeBounds.height);
  const windowSurface: Surface | null = windowRadius === undefined ? null : {
    el: null,
    rect: windowRect,
    corners: names.map(({ name, key }, index) => ({
      name, key, x: windowRadius, y: windowRadius, squircle: true, box: cornerBox(windowRect, [], getComputedStyle(document.documentElement), index),
    })),
  };
  const cutoutOwners = surfaces.filter((surface) => surface.corners.some((corner) => corner.cutout));
  // How far in from the outer's corner the inner's is, along each axis.
  const insets = (inner: Surface, outer: Surface, index: number) => {
    const i = inner.corners[index]!.box;
    const o = outer.corners[index]!.box;
    return { dx: index === 0 || index === 3 ? i.x - o.x : o.x - i.x, dy: index < 2 ? i.y - o.y : o.y - i.y };
  };
  const clippedCorner = (inner: Surface, outer: Surface, index: number) => {
    if (outer.el && !outer.el.contains(inner.el!)) return false;
    const flush = (owner: Surface) => {
      const { dx, dy } = insets(inner, owner, index);
      // A 1px border is a hair over 1px where the layout lands on part of a pixel.
      return Math.abs(dx) <= 1.05 && Math.abs(dy) <= 1.05;
    };
    if (!flush(outer)) return false;
    if (outer.el) {
      const outside = getComputedStyle(outer.el);
      const covered = cutoutOwners.some((owner) =>
        owner.corners[index]!.cutout && owner.el?.contains(inner.el!) && owner !== inner && flush(owner));
      if (!covered && !(/hidden|clip/.test(outside.overflowX) && /hidden|clip/.test(outside.overflowY)) && outside.clipPath === "none") return false;
    }
    const own = getComputedStyle(inner.el!);
    const horizontalSide = index === 0 || index === 3 ? "Left" : "Right";
    const verticalSide = index < 2 ? "Top" : "Bottom";
    const shadowCovered = !paintedShadow(own) || (
      !/\binset\b/.test(own.boxShadow) && own.backgroundImage === "none" &&
      rgba(own.backgroundColor)[3] === 255 && Number(own.opacity) === 1
    );
    return shadowCovered && !paintedOutline(own) && !paintedSide(own, horizontalSide) && !paintedSide(own, verticalSide);
  };
  // An unpainted clip can supply the visible corner; keep intersecting curves when neither contains the other.
  const dominates = (a: Corner, b: Corner): boolean => {
    if (b.x === 0 || b.y === 0) return true;
    if (a.x < b.x || a.y < b.y) return false;
    if (a.cutoutMismatch || b.cutoutMismatch) return false;
    if ((!a.squircle && !a.round) || (!b.squircle && !b.round)) return false;
    if (a.squircle === b.squircle || !a.squircle) return true;
    // Monotone interval bounds prove containment of the squircle by the circular corner.
    const terms = (t: number) => [
      Math.max(0, 1 - a.x * (1 - t) / b.x) ** 2,
      Math.max(0, 1 - a.y * (1 - (1 - t ** 4) ** 0.25) / b.y) ** 2,
    ];
    const pending = [[0, 1, 0]];
    while (pending.length) {
      const [lo, hi, depth] = pending.pop()!;
      if (terms(hi!)[0]! + terms(lo!)[1]! <= 1 + 1e-10) continue;
      const mid = (lo! + hi!) / 2;
      if (terms(mid).reduce((sum, value) => sum + value, 0) > 1 + 1e-10 || depth! >= 16) return false;
      pending.push([lo!, mid, depth! + 1], [mid, hi!, depth! + 1]);
    }
    return true;
  };
  const surfaceByElement = new Map(surfaces.map((surface) => [surface.el, surface]));
  const clips = new Map<Element, Surface>();
  const effectiveCorner = (inner: Surface, index: number): Corner => {
    let corners = [inner.corners[index]!];
    for (let el = inner.el!.parentElement; el; el = el.parentElement) {
      if (surfaceByElement.has(el)) continue;
      let clip = clips.get(el);
      if (!clip) { clip = surface(el); clips.set(el, clip); }
      if (!clippedCorner(inner, clip, index)) continue;
      const corner = clip.corners[index]!;
      if (corner.x === 0 || corner.y === 0 || corners.some((own) => dominates(own, corner))) continue;
      corners = corners.filter((own) => !dominates(corner, own));
      corners.push(corner);
    }
    return corners.length === 1 ? corners[0]! : { ...corners[0]!, clippingCorners: corners };
  };
  const issues: PageIssue[] = [];
  // The nearest of same-size surfaces comes first, so a clip that rounds a picture is read before the unclipped box around it.
  const nearestFirst = [...surfaces].reverse();
  const fixedLayer = (el: Element) => {
    for (let node: Element | null = el; node; node = node.parentElement) if (getComputedStyle(node).position === "fixed") return node;
    return null;
  };
  // Something shown for a while over whatever is there: a toast, a dialog, a menu or a tooltip. Read from the box up to its
  // fixed layer only, since a live region around a whole page says nothing about a bar in it.
  const passing = 'dialog, output, [popover], [role="status"], [role="alert"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], [aria-live]:not([aria-live="off"])';
  const shownForAWhile = (el: Element, layer: Element) => {
    for (let node: Element | null = el; node; node = node === layer ? null : node.parentElement) if (node.matches(passing)) return true;
    return false;
  };
  // Whether scrolling moves a panel out from under what is fixed over it. It is scrolled and measured, not read from the styles, since
  // what a sticky panel does depends on its scroller, its parent's room and what is above it. A panel stays when a screenful of
  // scrolling, down or across, leaves its corner round the layer (`holds`, given how far the panel moved); every scroller goes back
  // to where it was before the page draws again.
  const scrollsAway = (panel: Element, layer: Element, holds: (x: number, y: number) => boolean) => {
    const root = document.documentElement;
    const rootStyle = getComputedStyle(root);
    // The page's own scrolling follows <html>, or <body> when <html> leaves its overflow alone.
    const ofPage = rootStyle.overflowX === "visible" && rootStyle.overflowY === "visible" ? document.body : root;
    const place = () => {
      const a = panel.getBoundingClientRect();
      const b = layer.getBoundingClientRect();
      return [a.left - b.left, a.top - b.top] as const;
    };
    const [x, y] = place();
    for (let node = panel.parentElement; node; node = node.parentElement) {
      if (node === ofPage && node !== root) continue;
      const style = getComputedStyle(node === root ? ofPage : node);
      const scrolls = node === root ? /visible|auto|scroll/ : /auto|scroll/;
      // The window, not `document.scrollingElement`, which is null on a page with no doctype whose <body> scrolls by itself.
      const scroller = node === root ? window : node;
      const box = node;
      const at = () => (scroller === window ? [scrollX, scrollY] : [box.scrollLeft, box.scrollTop]) as [number, number];
      const [left, top] = at();
      const by = { x: scrolls.test(style.overflowX) ? innerWidth : 0, y: scrolls.test(style.overflowY) ? innerHeight : 0 };
      try {
        for (const [dx, dy] of [[0, by.y], [by.x, 0]] as const) {
          for (const way of [1, -1]) {
            scroller.scrollTo({ left: left + dx * way, top: top + dy * way, behavior: "instant" });
            const [nowX, nowY] = place();
            if (!holds(nowX - x, nowY - y)) return true;
            // A panel that held still while there was room this way is stuck: the other way is where it came from.
            const [atX, atY] = at();
            const roomy = atY !== top || atX !== left;
            if (roomy && Math.abs(nowX - x) <= 1 && Math.abs(nowY - y) <= 1) break;
          }
          scroller.scrollTo({ left, top, behavior: "instant" });
        }
      } finally {
        scroller.scrollTo({ left, top, behavior: "instant" });
      }
    }
    return false;
  };
  for (const inner of surfaces) {
    if (optedOut(inner.el!)) continue;
    const i = inner.rect;
    const layer = fixedLayer(inner.el!);
    const passes = layer !== null && shownForAWhile(inner.el!, layer);
    const roundAction = inner.el!.matches('button, [role="button"]') && Math.abs(i.width - i.height) < 1 &&
      inner.corners.every((corner) => corner.round && !corner.squircle &&
        Math.abs(corner.x - i.width / 2) < 1 && Math.abs(corner.y - i.height / 2) < 1);
    const outers = [...nearestFirst, ...(windowSurface ? [windowSurface] : [])]
      .filter((outer) => {
        if (outer === inner || (outer.el && optedOut(outer.el))) return false;
        // A round sibling action over a picture is not the picture's inset surface.
        if (roundAction && outer.el && !outer.el.contains(inner.el!)) return false;
        const o = outer.rect;
        return i.left >= o.left - 1 && i.top >= o.top - 1 && i.right <= o.right + 1 && i.bottom <= o.bottom + 1 &&
          (outer.el === null || o.width > i.width + 0.5 || o.height > i.height + 0.5 || (outer.el.contains(inner.el!) && !inner.el!.contains(outer.el)));
      })
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height);
    const failures = new Map<Surface, string[]>();
    for (const index of inner.corners.keys()) {
      const corner = effectiveCorner(inner, index);
      for (const outer of outers) {
        const oc = outer.corners[index]!;
        if (oc.inverse || Math.min(oc.x, oc.y) < 6 || oc.x >= oc.box.width / 2 - 0.5 || oc.y >= oc.box.height / 2 - 0.5) continue;
        const { dx, dy } = insets(inner, outer, index);
        const near = (x: number, y: number) => x >= -1 && y >= -1 && x < oc.x / 2 && y < oc.y / 2;
        if (!near(dx, dy)) continue;
        // A toast or a menu only passes over a panel that is not around it, and so does a bar the panel scrolls out from under. A bar
        // fixed over a panel that keeps its place, as two fixed boxes do, or right on the panel's corner is still compared.
        if (layer && outer.el && !outer.el.contains(inner.el!) && !layer.contains(outer.el) && !fixedLayer(outer.el) &&
          (passes || ((dx > 1 || dy > 1) &&
            scrollsAway(outer.el, layer, (x, y) => near(index === 0 || index === 3 ? dx - x : dx + x, index < 2 ? dy - y : dy + y))))) continue;
        // A small box well inside the curve is content, not a nested corner.
        const exponent = oc.squircle ? 4 : 2;
        const norm = ((1 - Math.max(0, dx) / oc.x) ** exponent + (1 - Math.max(0, dy) / oc.y) ** exponent) ** (1 / exponent);
        const distanceInside = norm < 1 ? (1 / norm - 1) * Math.hypot(oc.x - dx, oc.y - dy) : 0;
        if (distanceInside > 5) continue;
        if (clippedCorner(inner, outer, index) && dominates(oc, corner)) break;
        const innerPaint = paintedCorner(inner, index);
        if (innerPaint === false) break;
        const outerPaint = paintedCorner(outer, index);
        if (outerPaint === false) continue;
        const wantX = Math.max(0, oc.x - Math.max(0, dx));
        const wantY = Math.max(0, oc.y - Math.max(0, dy));
        const wrongRadius = Math.abs(corner.x - wantX) > 1 || Math.abs(corner.y - wantY) > 1;
        const clipMismatch = corner.clippingCorners?.some((part) => !part.squircle || Math.abs(part.x - wantX) > 1 || Math.abs(part.y - wantY) > 1);
        // A capsule's end nests in a corner of the same continuous curve: a squircle round it would leave a wedge between them.
        const capsuleEnd = corner.capsule && Boolean(corner.continuous) && corner.continuous === oc.continuous;
        const wrongShape = !capsuleEnd && (!corner.squircle || !oc.squircle);
        if (wrongRadius || wrongShape || clipMismatch) {
          const actual = Math.abs(corner.x - corner.y) < 0.5 ? `${Math.round(corner.x)}px` : `${Math.round(corner.x)}x${Math.round(corner.y)}px`;
          const expected = Math.abs(wantX - wantY) < 0.5 ? `${Math.round(wantX)}px` : `${Math.round(wantX)}x${Math.round(wantY)}px`;
          const shape = clipMismatch ? "; the visible corner combines incompatible clipping curves" : corner.cutoutMismatch ? "; the painted cutout does not match its stated squircle radius" : wrongShape ? "; both corners must be squircles" : "";
          const details = failures.get(outer) ?? [];
          const unknown = typeof innerPaint === "string" ? innerPaint : typeof outerPaint === "string" ? outerPaint : null;
          details.push(unknown === "cross-origin"
            ? `${corner.name}: cannot inspect the image's painted corner; serve the image with CORS and set crossorigin`
            : unknown === "position"
              ? `${corner.name}: cannot resolve the image's object-position to inspect its painted corner`
              : `${corner.name}: ${actual}, expected ${expected}${shape}`);
          failures.set(outer, details);
        }
        break;
      }
    }
    for (const [outer, details] of failures) {
      issues.push({
        ref: ref(inner.el!),
        rule: "corners-nest",
        element: `${describe(inner.el!)} in ${outer.el ? describe(outer.el) : "the native window"}`,
        detail: `${details.join("; ")}: use the outer radius less the inset`,
      });
    }
  }
  return issues;
}

/**
 * Focuses the page's controls the way a keyboard does and checks their focus rings against the corners around them. A browser draws an
 * outline's outer curve at the element's radius plus the outline's offset and width, so the ring is concentric with the
 * element by construction; what breaks it is a clip. The ring is reported when the element's own clip-path (a squircle
 * fallback's) cuts it, or when an ancestor that clips (overflow other than visible, or a clip-path) cuts its sides or its
 * rounded corner. A side a scroller can still bring into view is left alone. Reported as `ring-nest`; waive one with `data-ouro-allow="ring-nest"` and a `data-ouro-allow-why`.
 * Focus returns to where it was, and the controls keep their own outline and transition. Ouro hides its rings until a
 * key moves focus, so the page counts as used by keyboard while this runs.
 */
// Runs in the page: the runner serializes this function into page.evaluate.
function findFocusRingIssues(): PageIssue[] {
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `n${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}`;
  const optedOut = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes("ring-nest") || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const shown = (el: Element) => {
    if (el.closest("[hidden], template, .visually-hidden, .sr-only, [inert], details:not([open]) > :not(summary)")) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) <= 0.05) return false;
      if (n === el && s.clipPath === "inset(50%)") return false;
    }
    return true;
  };
  const px = (value: string) => parseFloat(value) || 0;
  // A computed radius is "6px 6px", "50%" or "9999px 9999px": its two radii, before the box scales them down to fit.
  const radii = (s: CSSStyleDeclaration, width: number, height: number) => {
    const sides = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;
    const raw = sides.map((side) => {
      const [x, y = x] = s.getPropertyValue(`border-${side.replace(/[A-Z]/g, (c, i) => (i ? "-" : "") + c.toLowerCase())}-radius`).split(" ") as [string, string?];
      return { x: x.endsWith("%") ? (parseFloat(x) / 100) * width : px(x), y: y.endsWith("%") ? (parseFloat(y) / 100) * height : px(y) };
    });
    const f = Math.min(1,
      width / Math.max(1e-6, raw[0]!.x + raw[1]!.x), width / Math.max(1e-6, raw[3]!.x + raw[2]!.x),
      height / Math.max(1e-6, raw[0]!.y + raw[3]!.y), height / Math.max(1e-6, raw[1]!.y + raw[2]!.y));
    return raw.map((r) => ({ x: r.x * f, y: r.y * f }));
  };
  const exponent = (s: CSSStyleDeclaration) => (/squircle|superellipse\(2\)/.test(s.getPropertyValue("corner-shape")) ? 4 : 2);
  type Box = { left: number; top: number; right: number; bottom: number };
  type Radius = { x: number; y: number };
  type Part = { box: Box; own: Radius[] };
  type Point = { x: number; y: number; inX: number; inY: number; at: string };
  const cornerNames = ["top left", "top right", "bottom right", "bottom left"];
  const round = (n: number) => Math.round(n * 10) / 10;
  const webkit = navigator.vendor.startsWith("Apple");
  const containsFixed = (s: CSSStyleDeclaration) =>
    [s.transform, s.translate, s.scale, s.rotate, s.perspective, s.filter, s.getPropertyValue("backdrop-filter")].some((v) => v && v !== "none") ||
    /paint|layout|strict|content/.test(s.contain) || /transform|translate|scale|rotate|perspective|filter/.test(s.willChange);
  /** The boxes the element's outline goes round, with their corner radii: a link's lines and its taller children. */
  const ringParts = (el: Element, s: CSSStyleDeclaration, grow: number, reach: number): Part[] => {
    const drawn = (r: DOMRect) => r.width > 0 && r.height > 0;
    const rects = [...el.getClientRects()];
    const auto = s.outlineStyle === "auto";
    let lines: Box[] = rects.filter(drawn);
    const children: Box[] = [];
    const blocks: DOMRect[] = [];
    if (s.display === "inline") {
      const visit = (parent: Element) => {
        for (const child of parent.children) {
          const cs = getComputedStyle(child);
          if (cs.display === "none" || cs.float !== "none" || cs.position === "absolute" || cs.position === "fixed") continue;
          const replaced = child.matches("img, svg, video, canvas, iframe, object, embed, input, button, select, textarea");
          if (cs.display === "contents" || (cs.display === "inline" && !replaced)) visit(child);
          else if (cs.display.startsWith("inline")) children.push(...[...child.getClientRects()].filter(drawn));
          else blocks.push(...child.getClientRects());
        }
      };
      visit(el);
      // A block inside a link is one of the link's boxes, but Chromium draws only an auto outline round it.
      if (!webkit && !auto) lines = lines.filter((l) => !blocks.some((r) => Math.abs(l.left - r.left) < 0.5 && Math.abs(l.top - r.top) < 0.5 && Math.abs(l.right - r.right) < 0.5 && Math.abs(l.bottom - r.bottom) < 0.5));
    }
    const parts = [...lines, ...children].map((box) => ({ box, own: radii(s, box.right - box.left, box.bottom - box.top).map((v) => ({ x: v.x > 0 ? v.x + grow : 0, y: v.y > 0 ? v.y + grow : 0 })) }));
    const square = { x: 0, y: 0 };
    // Chromium squares every corner of a link that starts with an empty line.
    if (!webkit && !auto && rects.length > 1 && !rects[0]!.width) for (const part of parts) part.own = part.own.map(() => square);
    // WebKit draws lines whose outlines meet as one shape, rounding only the first line's start and the last line's end.
    if (webkit && !children.length && !blocks.length) {
      const starts = s.direction === "rtl" ? [1, 2] : [0, 3];
      const meets = (a: Part | undefined, b: Part | undefined) => Boolean(a && b) &&
        a!.box.left - reach <= b!.box.right + reach && b!.box.left - reach <= a!.box.right + reach && a!.box.top - reach <= b!.box.bottom + reach && b!.box.top - reach <= a!.box.bottom + reach;
      const joins = parts.map((part, i) => ({ before: meets(parts[i - 1], part), after: meets(part, parts[i + 1]) }));
      parts.forEach((part, i) => {
        const { before, after } = joins[i]!;
        if (before || after) part.own = part.own.map((v, corner) => ((starts.includes(corner) ? !before : !after) ? v : square));
      });
    }
    return parts;
  };
  const ringOf = ({ box }: Part, grow: number): Box => ({ left: box.left - grow, top: box.top - grow, right: box.right + grow, bottom: box.bottom + grow });
  /** Points just inside the ring's outer edge, with the direction that leads in to the control. */
  const ringPoints = (part: Part, grow: number, n: number): Point[] => {
    const ring = ringOf(part, grow);
    const points: Point[] = [];
    const along = (from: number, to: number, add: (v: number) => void) => {
      const steps = Math.max(1, Math.ceil((to - from) / 8));
      for (let k = 0; k <= steps; k++) add(from + ((to - from) * k) / steps);
    };
    const [tl, tr, br, bl] = part.own as [Radius, Radius, Radius, Radius];
    // Nearer a corner than the control's own edge, a line straight in can miss the control; the corner's points cover it.
    along(ring.left + Math.max(tl.x, grow), ring.right - Math.max(tr.x, grow), (x) => points.push({ x, y: ring.top + 0.5, inX: 0, inY: 1, at: "top" }));
    along(ring.top + Math.max(tr.y, grow), ring.bottom - Math.max(br.y, grow), (y) => points.push({ x: ring.right - 0.5, y, inX: -1, inY: 0, at: "right" }));
    along(ring.left + Math.max(bl.x, grow), ring.right - Math.max(br.x, grow), (x) => points.push({ x, y: ring.bottom - 0.5, inX: 0, inY: -1, at: "bottom" }));
    along(ring.top + Math.max(tl.y, grow), ring.bottom - Math.max(bl.y, grow), (y) => points.push({ x: ring.left + 0.5, y, inX: 1, inY: 0, at: "left" }));
    part.own.forEach((o, i) => {
      const sx = i === 0 || i === 3 ? 1 : -1, sy = i < 2 ? 1 : -1;
      const x0 = sx > 0 ? ring.left : ring.right, y0 = sy > 0 ? ring.top : ring.bottom;
      for (let k = 1; k <= 7; k++) {
        const t = (k / 8) * (Math.PI / 2);
        const inX = sx * Math.cos(t), inY = sy * Math.sin(t);
        const square = o.x < 1 || o.y < 1;
        points.push({
          x: x0 + (square ? 0 : sx * o.x * (1 - Math.cos(t) ** (2 / n))) + inX * 0.75,
          y: y0 + (square ? 0 : sy * o.y * (1 - Math.sin(t) ** (2 / n))) + inY * 0.75,
          inX, inY, at: cornerNames[i]!,
        });
        if (square) break;
      }
    });
    return points;
  };
  /**
   * Asks the browser which points an element's clip-path leaves visible, by laying a stand-in with the same box and
   * clip-path over the page for a moment. Undefined when it can't be asked.
   */
  const clipPathTest = (host: Element, s: CSSStyleDeclaration) => {
    const r = host.getBoundingClientRect();
    const width = (host as HTMLElement).offsetWidth || r.width, height = (host as HTMLElement).offsetHeight || r.height;
    const probe = document.createElement("div");
    if (typeof probe.showPopover !== "function" || !r.width || !r.height) return undefined;
    const set = (el: HTMLElement, styles: Record<string, string>) => {
      for (const [name, value] of Object.entries({ all: "initial", ...styles })) el.style.setProperty(name, value, "important");
    };
    const copied = Object.fromEntries([
      ...["top", "right", "bottom", "left"].flatMap((side) => [`border-${side}-width`, `padding-${side}`]),
      ...["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => `border-${corner}-radius`), "corner-shape",
    ].map((name) => [name, s.getPropertyValue(name)]).filter(([, value]) => value));
    set(probe, { display: "block", position: "fixed", margin: "0", "box-sizing": "border-box", width: `${width}px`, height: `${height}px`, "border-style": "solid", "border-color": "transparent", ...copied, overflow: "visible", "pointer-events": "auto" });
    probe.popover = "manual";
    const target = document.createElement("div");
    set(target, { display: "block", position: "absolute", inset: "-2000px", "pointer-events": "auto" });
    probe.append(target);
    ([...document.querySelectorAll("dialog:modal")].at(-1) ?? document.body).append(probe);
    probe.showPopover();
    const place = (x: number, y: number) => {
      probe.style.setProperty("left", `${x}px`, "important");
      probe.style.setProperty("top", `${y}px`, "important");
    };
    let left = 0, top = 0;
    place(left, top);
    const hit = (x: number, y: number) => {
      const hitX = left + x, hitY = top + y;
      if (hitX < 1 || hitY < 1 || hitX > innerWidth - 1 || hitY > innerHeight - 1) {
        left = innerWidth / 2 - x;
        top = innerHeight / 2 - y;
        place(left, top);
      }
      const found = document.elementFromPoint(left + x, top + y);
      return found === target || found === probe;
    };
    const works = hit(width / 2, height / 2);
    probe.style.setProperty("clip-path", s.clipPath, "important");
    if (!works) {
      probe.remove();
      return undefined;
    }
    return {
      visible: (x: number, y: number) => hit(((x - r.left) * width) / r.width, ((y - r.top) * height) / r.height),
      done: () => probe.remove(),
    };
  };
  /** The sides a sticky box is held to while its scroller scrolls. */
  const heldSides = (s: CSSStyleDeclaration) => (s.position === "sticky" ? (["left", "right", "top", "bottom"] as const).filter((side) => s[side] !== "auto") : []);
  /** Whether a box's scroll starts at its right and at its bottom, where its scroll offsets are negative. */
  const startsAtEnd = (s: CSSStyleDeclaration) => {
    const across = s.writingMode.startsWith("horizontal");
    let inline = (s.direction === "rtl") !== (s.writingMode === "sideways-lr");
    let block = /-rl$/.test(s.writingMode);
    if (s.display.endsWith("flex")) {
      const row = s.flexDirection.startsWith("row");
      const main = s.flexDirection.endsWith("reverse"), cross = s.flexWrap === "wrap-reverse";
      if (row ? main : cross) inline = !inline;
      if (row ? cross : main) block = !block;
    }
    return across ? { x: inline, y: block } : { x: block, y: inline };
  };
  const controls = [...document.querySelectorAll<HTMLElement>(
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]',
  )].filter((el) => !(el as HTMLButtonElement).disabled && shown(el) && !optedOut(el)).slice(0, 400);
  const before = document.activeElement as HTMLElement | null;
  const seen = new Set<string>();
  const root = document.documentElement;
  const rootMarks = ["data-ouro-modality", "data-ouro-input-seen"].map((name) => [name, root.getAttribute(name)] as const);
  const pressMarks = ["data-ouro-pressed-focus", "data-ouro-pressed-within"].map((name) => [name, [...document.querySelectorAll(`[${name}]`)]] as const);
  root.setAttribute("data-ouro-modality", "keyboard");
  root.setAttribute("data-ouro-input-seen", "");
  for (const el of controls) {
    const quiet = [el.style.getPropertyValue("transition"), el.style.getPropertyPriority("transition")] as const;
    el.style.setProperty("transition", "none", "important");
    try {
      el.focus({ focusVisible: true, preventScroll: true } as FocusOptions);
      if (document.activeElement !== el) continue;
      for (let n: Element | null = el; n; n = n.parentElement) for (const [name] of pressMarks) n.removeAttribute(name);
      const s = getComputedStyle(el);
      const width = px(s.outlineWidth);
      if (s.outlineStyle === "none" || width <= 0) continue;
      const grow = width + px(s.outlineOffset);
      if (grow <= 0) continue;
      // A wrapped link's outline is drawn round each line; its bounding box also covers the empty space beside them.
      let parts = ringParts(el, s, grow, px(s.outlineOffset) + width / 2);
      const whole = parts.reduce<Box>((w, { box }) => ({ left: Math.min(w.left, box.left), top: Math.min(w.top, box.top), right: Math.max(w.right, box.right), bottom: Math.max(w.bottom, box.bottom) }), el.getBoundingClientRect());
      const ringN = exponent(s);
      const problems: string[] = [];
      // How far the scrollers passed so far can still bring the control in from each side, where a person sees the ring whole.
      const room = { left: 0, right: 0, top: 0, bottom: 0 };
      const reveals = (at: string, by: number) => at.split(" ").some((side) => room[side as keyof Box] >= by);
      // Drops the parts the clip hides, and reports the ones it leaves without their whole ring.
      const readClipPath = (host: Element, hs: CSSStyleDeclaration, report: (cuts: Map<string, number>) => string) => {
        const test = clipPathTest(host, hs);
        if (!test) return;
        parts = parts.filter(({ box }) => {
          const midX = (box.left + box.right) / 2, midY = (box.top + box.bottom) / 2;
          // A control's own clip can shape it, such as a slanted button; it hides the control only when its middle is gone.
          // inset(50%) leaves a single point there, so this reads 1px around it.
          if (host === el) return [-1, 1].every((by) => test.visible(midX + by, midY + by) && test.visible(midX + by, midY - by));
          return test.visible(midX, box.top + 1) && test.visible(midX, box.bottom - 1) && test.visible(box.left + 1, midY) && test.visible(box.right - 1, midY);
        });
        for (const part of parts) {
          const cuts = new Map<string, number>();
          for (const { x, y, inX, inY, at } of ringPoints(part, grow, ringN)) {
            let by = 0;
            while (by < grow && !test.visible(x + inX * by, y + inY * by)) by += by ? 0.5 : 0.25;
            // Steps fall between half pixels, since browsers differ on whether a point on the clip's edge is visible.
            if (by && !reveals(at, Math.min(by + 0.25, grow))) cuts.set(at, Math.max(cuts.get(at) ?? 0, Math.min(by + 0.25, grow)));
          }
          if (cuts.size) problems.push(report(cuts));
        }
        test.done();
      };
      const listCuts = (cuts: Map<string, number>) => {
        const sides = [...cuts].filter(([at]) => !cornerNames.includes(at));
        return (sides.length ? sides : [...cuts]).map(([at, by]) => `${at}${sides.length ? "" : " corner"} by ${round(by)}px`).join(", ");
      };
      if (s.clipPath !== "none") readClipPath(el, s, (cuts) => `its own clip-path cuts the ${round(grow)}px ring: ${listCuts(cuts)}`);
      // An absolute or fixed control is clipped only by the boxes from its containing block outwards.
      let position = s.position;
      let held: (keyof Box)[] = [], own = heldSides(s);
      for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        const as = getComputedStyle(a);
        const contains = position === "fixed" ? containsFixed(as) : position === "absolute" ? as.position !== "static" || containsFixed(as) : true;
        if (contains) position = as.position;
        const stuck = [...held, ...own];
        held = contains && /auto|scroll|hidden/.test(`${as.overflowX} ${as.overflowY}`) ? [] : stuck;
        own = contains ? heldSides(as) : [];
        if (as.display === "contents" || (a as HTMLElement).dataset?.ouroAllow) continue;
        const clipsX = as.overflowX !== "visible", clipsY = as.overflowY !== "visible";
        if (contains && as.display !== "inline" && (clipsX || clipsY)) {
          const r = a.getBoundingClientRect();
          const bw = { t: px(as.borderTopWidth), r: px(as.borderRightWidth), b: px(as.borderBottomWidth), l: px(as.borderLeftWidth) };
          const scrolls = (clipsX && as.overflowX !== "clip") || (clipsY && as.overflowY !== "clip");
          // Only overflow: clip takes a margin; it's measured from the padding box unless it names another.
          const margin = scrolls ? "" : as.getPropertyValue("overflow-clip-margin");
          const by = parseFloat(/-?[\d.]+px/.exec(margin)?.[0] ?? "0");
          const edge = (border: number, padding: string) => (margin.includes("border-box") ? 0 : border + (margin.includes("content-box") ? px(padding) : 0)) - by;
          const out = { l: edge(bw.l, as.paddingLeft), t: edge(bw.t, as.paddingTop), r: edge(bw.r, as.paddingRight), b: edge(bw.b, as.paddingBottom) };
          const clip = {
            left: clipsX ? r.left + out.l : -Infinity, right: clipsX ? r.right - out.r : Infinity,
            top: clipsY ? r.top + out.t : -Infinity, bottom: clipsY ? r.bottom - out.b : Infinity,
          };
          const inside = (box: Box) => box.left >= clip.left - 0.5 && box.top >= clip.top - 0.5 && box.right <= clip.right + 0.5 && box.bottom <= clip.bottom + 0.5;
          // A control scrolled partly out of its scroller is cut by the scroll, not by the ring's size, here and further out.
          if (scrolls && !inside(whole)) break;
          parts = parts.filter(({ box }) => inside(box));
          const ends = startsAtEnd(as);
          const add = (low: keyof Box, high: keyof Box, at: number, most: number, atEnd: boolean) => {
            const passed = atEnd ? most + at : at;
            if (!stuck.includes(low)) room[low] += Math.max(0, passed);
            if (!stuck.includes(high)) room[high] += Math.max(0, most - passed);
          };
          if (/auto|scroll/.test(as.overflowX)) add("left", "right", a.scrollLeft, a.scrollWidth - a.clientWidth, ends.x);
          if (/auto|scroll/.test(as.overflowY)) add("top", "bottom", a.scrollTop, a.scrollHeight - a.clientHeight, ends.y);
          for (const part of parts) {
            const ring = ringOf(part, grow);
            const beyond: [keyof Box, number][] = [["left", clip.left - ring.left], ["top", clip.top - ring.top], ["right", ring.right - clip.right], ["bottom", ring.bottom - clip.bottom]];
            const cuts = beyond.filter(([side, over]) => over > 0.5 && !reveals(side, over));
            if (cuts.length) {
              problems.push(`${cuts.map(([side, over]) => `${side} by ${round(over)}px`).join(", ")}: ${describe(a)} clips the ring`);
              continue;
            }
            // With one axis open there is no corner to round.
            if (!clipsX || !clipsY) continue;
            const ar = radii(as, r.width, r.height).map((v, i) => ({ x: v.x && Math.max(0, v.x - (i === 0 || i === 3 ? out.l : out.r)), y: v.y && Math.max(0, v.y - (i < 2 ? out.t : out.b)) }));
            const n = exponent(as);
            for (let i = 0; i < 4; i++) {
              const c = ar[i]!, o = part.own[i]!;
              if (c.x < 1 || c.y < 1) continue;
              const left = i === 0 || i === 3, top = i < 2;
              const cx = left ? clip.left + c.x : clip.right - c.x, cy = top ? clip.top + c.y : clip.bottom - c.y;
              const rx = o.x, ry = o.y;
              const ox = left ? ring.left + rx : ring.right - rx, oy = top ? ring.top + ry : ring.bottom - ry;
              let worst = 0;
              // Points along the ring's outer corner, tested against the clip's rounded corner.
              for (let k = 0; k <= 8; k++) {
                const t = (k / 8) * (Math.PI / 2);
                const ux = Math.cos(t) ** (2 / ringN), uy = Math.sin(t) ** (2 / ringN);
                const px_ = left ? ox - rx * ux : ox + rx * ux, py_ = top ? oy - ry * uy : oy + ry * uy;
                const inZone = left ? px_ < cx : px_ > cx;
                const inZoneY = top ? py_ < cy : py_ > cy;
                if (!inZone || !inZoneY) continue;
                const norm = ((Math.abs(px_ - cx) / c.x) ** n + (Math.abs(py_ - cy) / c.y) ** n) ** (1 / n);
                worst = Math.max(worst, (norm - 1) * Math.min(c.x, c.y));
              }
              if (worst > 0.75 && !reveals(cornerNames[i]!, worst))
                problems.push(`${cornerNames[i]} corner by ${round(worst)}px: ${describe(a)}'s rounded corner clips the ring; its radius would have to be at least the ring's ${Math.round(Math.max(rx, ry))}px plus the ring's inset`);
            }
          }
        }
        if (as.clipPath !== "none") readClipPath(a, as, (cuts) => `${listCuts(cuts)}: ${describe(a)}'s clip-path cuts the ring`);
      }
      const uniqueProblems = [...new Set(problems)];
      if (uniqueProblems.length && !seen.has(describe(el) + uniqueProblems.join())) {
        seen.add(describe(el) + uniqueProblems.join());
        issues.push({ ref: ref(el), rule: "ring-nest", element: `${describe(el)} focus ring`, detail: `${uniqueProblems.join("; ")}: round the container no tighter than the ring's outer curve, or inset the control so the ring fits inside` });
      }
    } finally {
      el.blur();
      if (quiet[0]) el.style.setProperty("transition", quiet[0], quiet[1]);
      else el.style.removeProperty("transition");
    }
  }
  for (const [name, value] of rootMarks) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  before?.focus({ preventScroll: true });
  for (const [name, marked] of pressMarks) for (const n of marked) n.setAttribute(name, "");
  return issues;
}
