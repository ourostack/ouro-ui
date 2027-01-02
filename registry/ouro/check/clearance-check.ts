export { findClearanceIssues };

import type { PageIssue } from "./size-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside its function.
//
//   clearance   words drawn across the edge of a surface they don't belong to (a fill unlike what is behind it, a
//               border on every side, or a picture), or words or paint across the outline keyboard focus draws, by
//               more than `slackPx` on both sides of that edge. Words wholly on a picture are an overlay, and words
//               that fit a surface of their own (a badge, a tooltip) are on it, so both pass. So does a surface that
//               floats over the words, and words or a surface that scrolling brings together
//
// The runner reads it at rest, and again with each card that reveals a part hovered and then focused, naming that in
// `state`. An element opts out with data-ouro-allow="clearance" and a reason in data-ouro-allow-why.

function findClearanceIssues({ slackPx = 2, state = "" }: { slackPx?: number; state?: string } = {}): PageIssue[] {
  interface Box { left: number; top: number; right: number; bottom: number }
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (...els: Element[]) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `q${counter.__ouroCheckRef}`;
    for (const el of els) el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const describe = (el: Element) => {
    const words = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ");
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${words ? ` "${words.slice(0, 40)}${words.length > 40 ? "…" : ""}"` : ""}`;
  };
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element) => {
    const known = styles.get(el) ?? getComputedStyle(el);
    styles.set(el, known);
    return known;
  };
  // Judged: shown, still, and with no opt-out on it or around it.
  const judgedMemo = new Map<Element, boolean>();
  const judged = (el: Element): boolean => {
    const known = judgedMemo.get(el);
    if (known != null) return known;
    const s = styleOf(el);
    const rules = (el.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
    const allowed = (rules.includes("clearance") || rules.includes("all")) && (el.getAttribute("data-ouro-allow-why") ?? "").trim() !== "";
    const moving = el.getAnimations().some((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime as number));
    const result = !allowed && !moving && s.display !== "none" && Number(s.opacity) > 0.05 && s.clipPath !== "inset(50%)" && !el.matches("[hidden], [inert], details:not([open]) > :not(summary)") && (el.parentElement ? judged(el.parentElement) : true);
    judgedMemo.set(el, result);
    return result;
  };
  const clear = (color: string) => color === "transparent" || /^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
  const solid = (color: string) => color !== "transparent" && !/^rgba\(|\/ /.test(color);
  const isPicture = (el: Element) => el.matches("img, video, canvas");
  const paintBoxes = (el: Element, rect: DOMRect): Box[] => {
    const box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    if (isPicture(el)) return [box];
    const s = styleOf(el);
    const boxes = s.backgroundImage !== "none" || !clear(s.backgroundColor) ? [box] : [];
    for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
      const name = side.toLowerCase();
      const width = parseFloat(s.getPropertyValue(`border-${name}-width`));
      if (width <= 0 || ["none", "hidden"].includes(s.getPropertyValue(`border-${name}-style`)) || clear(s.getPropertyValue(`border-${name}-color`))) continue;
      boxes.push({
        left: side === "Left" ? rect.left : side === "Right" ? rect.right - width : rect.left,
        top: side === "Top" ? rect.top : side === "Bottom" ? rect.bottom - width : rect.top,
        right: side === "Left" ? rect.left + width : side === "Right" ? rect.right : rect.right,
        bottom: side === "Top" ? rect.top + width : side === "Bottom" ? rect.bottom : rect.bottom,
      });
    }
    return boxes;
  };
  const isSurface = (el: Element) => {
    if (isPicture(el)) return true;
    const s = styleOf(el);
    if (s.backgroundImage !== "none") return true;
    if (["Top", "Right", "Bottom", "Left"].every((side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && !clear(s.getPropertyValue(`border-${side.toLowerCase()}-color`)))) return true;
    if (clear(s.backgroundColor)) return false;
    for (let n = el.parentElement; n; n = n.parentElement) {
      const behind = styleOf(n);
      if (behind.backgroundImage !== "none") return true;
      if (!clear(behind.backgroundColor)) return behind.backgroundColor !== s.backgroundColor;
    }
    return true;
  };
  // What a box shows once `first` and each box around it that clips has cut it. An absolutely positioned one passes a
  // clip on an ancestor that isn't positioned, and a fixed one passes them all.
  const shown = (box: Box, first: Element | null, position: string): Box => {
    let { left, top, right, bottom } = box;
    let from = position;
    for (let n = first; n && n !== document.body && from !== "fixed"; n = n.parentElement) {
      const s = styleOf(n);
      if (from === "absolute" && s.position === "static") continue;
      from = s.position;
      const r = n.getBoundingClientRect();
      if (s.overflowX !== "visible") [left, right] = [Math.max(left, r.left), Math.min(right, r.right)];
      if (s.overflowY !== "visible") [top, bottom] = [Math.max(top, r.top), Math.min(bottom, r.bottom)];
    }
    return { left, top, right, bottom };
  };
  const inside = (a: Box, b: Box) => a.left >= b.left - slackPx && a.right <= b.right + slackPx && a.top >= b.top - slackPx && a.bottom <= b.bottom + slackPx;
  // How far words run over an edge between `outer` and `inner`: 0 unless they show on both sides of it.
  const over = (ink: Box, outer: Box, inner: Box) => {
    const x = Math.min(ink.right, outer.right) - Math.max(ink.left, outer.left);
    const y = Math.min(ink.bottom, outer.bottom) - Math.max(ink.top, outer.top);
    if (x <= slackPx || y <= slackPx) return 0;
    const across = (ink.left < outer.left - slackPx && ink.right > inner.left + slackPx) || (ink.right > outer.right + slackPx && ink.left < inner.right - slackPx);
    const down = (ink.top < outer.top - slackPx && ink.bottom > inner.top + slackPx) || (ink.bottom > outer.bottom + slackPx && ink.top < inner.bottom - slackPx);
    return across ? x : down ? y : 0;
  };
  const elements = [...document.body.querySelectorAll("*")];
  const surfaces = elements.flatMap((el) => {
    if (el instanceof SVGElement || !judged(el) || (styleOf(el).display === "inline" && !isPicture(el)) || styleOf(el).visibility !== "visible") return [];
    const r = el.getBoundingClientRect();
    return r.width >= 16 && r.height >= 16 && isSurface(el) ? [{ el, box: shown(r, el.parentElement, styleOf(el).position) }] : [];
  });
  const surfaceBoxes = new Map(surfaces.map(({ el, box }) => [el, box]));
  // Between an element and the ancestor it shares with another one, that ancestor left out.
  const below = (el: Element, other: Element) => {
    const chain: Element[] = [];
    for (let n: Element | null = el; n && !n.contains(other); n = n.parentElement) chain.push(n);
    return chain;
  };
  const scrolls = (el: Element) => /auto|scroll/.test(styleOf(el).overflowX + styleOf(el).overflowY) && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
  const pinned = (el: Element) => /fixed|sticky/.test(styleOf(el).position);

  const outlined = (el: Element) => styleOf(el).outlineStyle !== "none" && !clear(styleOf(el).outlineColor) && parseFloat(styleOf(el).outlineWidth) > 0;
  // What draws the focus ring: the focused element, or the box around it that draws one for it, as a linked card does.
  let ringed = document.querySelector(":focus-visible");
  while (ringed && !outlined(ringed)) ringed = ringed.parentElement;
  const grown = (r: Box, by: number): Box => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by });
  const overlaps = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const ringBands = (inner: Box, outer: Box): Box[] => [
    { left: outer.left, top: outer.top, right: outer.right, bottom: inner.top },
    { left: outer.left, top: inner.bottom, right: outer.right, bottom: outer.bottom },
    { left: outer.left, top: inner.top, right: inner.left, bottom: inner.bottom },
    { left: inner.right, top: inner.top, right: outer.right, bottom: inner.bottom },
  ];

  const seen = new Set<Element>();
  const ringText = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement!;
    if (!node.textContent!.trim() || seen.has(el) || el instanceof SVGElement || !judged(el) || styleOf(el).visibility !== "visible") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // A line's box is taller than its letters: 0.35 of the font size either side of its middle is about a capital's height.
    const half = parseFloat(styleOf(el).fontSize) * 0.35;
    for (const line of range.getClientRects()) {
      const middle = (line.top + line.bottom) / 2;
      const ink = shown({ left: line.left, right: line.right, top: middle - half, bottom: middle + half }, el, "static");
      if (ink.right - ink.left <= slackPx || ink.bottom - ink.top <= slackPx) continue;
      // A solid fill behind the words hides the edge under them, even one the page's own color.
      const onOwn = (chain: Element[]) => chain.some((n) => inside(ink, surfaceBoxes.get(n) ?? n.getBoundingClientRect()) && (surfaceBoxes.has(n) || solid(styleOf(n).backgroundColor)));
      const hit = surfaces.find(({ el: other, box }) => {
        if (!over(ink, box, box) || other.contains(el) || el.contains(other)) return false;
        const mine = below(el, other);
        const theirs = below(other, el);
        return !onOwn(mine) && !mine.some(pinned) && !theirs.some((n) => scrolls(n) || /absolute|fixed|sticky/.test(styleOf(n).position));
      });
      const when = state ? `${state}, ` : "";
      if (hit) {
        seen.add(el);
        issues.push({ ref: ref(el, hit.el), rule: "clearance", element: describe(el), detail: `${when}its words run ${Math.round(over(ink, hit.box, hit.box))}px over the edge of ${describe(hit.el)}` });
        break;
      }
      if (!ringed) continue;
      const { outlineOffset, outlineWidth } = styleOf(ringed);
      // A link that wraps draws its ring around each line's piece.
      const crosses = [...ringed.getClientRects()].some((piece) => {
        const inner = grown(piece, parseFloat(outlineOffset));
        return over(ink, grown(inner, parseFloat(outlineWidth)), inner) > 0;
      });
      const mine = below(el, ringed);
      if (!crosses || onOwn(mine) || mine.some(pinned)) continue;
      seen.add(el);
      ringText.add(el);
      issues.push({ ref: ref(el, ringed), rule: "clearance", element: describe(el), detail: `${when}its words cross the focus ring of ${describe(ringed)}` });
      break;
    }
  }
  if (ringed) {
    const ringStyle = styleOf(ringed);
    const { outlineOffset, outlineWidth } = ringStyle;
    const rings = [...ringed.getClientRects()].map((piece) => {
      const inner = grown(piece, parseFloat(outlineOffset));
      return { inner, outer: grown(inner, parseFloat(outlineWidth)) };
    });
    const paintedRings = rings.flatMap(({ inner, outer }) => ringBands(inner, outer));
    const textCovered = (el: Element) => [...ringText].some((text) => el === text || el.contains(text));
    const overlay = getComputedStyle(ringed, "::after");
    const overlayZ = Number(overlay.zIndex);
    const border = (side: string) => parseFloat(ringStyle.getPropertyValue(`border-${side}-width`));
    const ringAboveChildren =
      ringStyle.position !== "static" && overlay.content !== "none" && overlay.content !== "normal" &&
      overlay.position === "absolute" && ["top", "right", "bottom", "left"].every((side) => parseFloat(overlay.getPropertyValue(side)) === -border(side)) &&
      Number.isFinite(overlayZ) && overlayZ > 0 && overlay.visibility === "visible" && Number(overlay.opacity) === 1 && overlay.transform === "none" &&
      overlay.outlineStyle === "solid" && solid(overlay.outlineColor) && overlay.mixBlendMode === "normal" &&
      overlay.clipPath === "none" && overlay.filter === "none" && overlay.maskImage === "none" &&
      ["top", "right", "bottom", "left"].every((side) => parseFloat(overlay.getPropertyValue(`margin-${side}`)) === 0 && parseFloat(overlay.getPropertyValue(`border-${side}-width`)) === 0 && parseFloat(overlay.getPropertyValue(`padding-${side}`)) === 0) &&
      Math.abs(parseFloat(overlay.width) - ringed.clientWidth - border("left") - border("right")) <= 1 &&
      Math.abs(parseFloat(overlay.height) - ringed.clientHeight - border("top") - border("bottom")) <= 1 &&
      ["outline-style", "outline-width", "outline-color", "outline-offset", "border-radius"].every((prop) => overlay.getPropertyValue(prop) === ringStyle.getPropertyValue(prop)) &&
      overlay.getPropertyValue("corner-shape") === ringStyle.getPropertyValue("corner-shape") &&
      (parseFloat(outlineOffset) < 0 || (ringStyle.overflowX === "visible" && ringStyle.overflowY === "visible")) &&
      ringed.scrollLeft === 0 && ringed.scrollTop === 0;
    for (const el of elements) {
      if (el === ringed || el.contains(ringed) || el instanceof SVGElement || !judged(el) || styleOf(el).visibility !== "visible" || textCovered(el)) continue;
      if (ringAboveChildren && ringed.contains(el) && below(el, ringed).every((n) => styleOf(n).zIndex === "auto" || Number(styleOf(n).zIndex) < overlayZ)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const boxes = paintBoxes(el, rect).map((box) => shown(box, el.parentElement, styleOf(el).position));
      const crossings = boxes.flatMap((box) => paintedRings.filter((band) => overlaps(box, band)).map((band) => ({ box, band })));
      if (!crossings.length || [...below(el, ringed)].some(pinned)) continue;
      const underFocusSurface = crossings.every(({ box, band }) => {
        const intersection = { left: Math.max(box.left, band.left), right: Math.min(box.right, band.right), top: Math.max(box.top, band.top), bottom: Math.min(box.bottom, band.bottom) };
        const stack = document.elementsFromPoint((intersection.left + intersection.right) / 2, (intersection.top + intersection.bottom) / 2);
        const paint = stack.indexOf(el);
        return paint >= 0 && stack.slice(0, paint).some((surface) => surface.contains(ringed) && !surface.contains(el) &&
          solid(styleOf(surface).backgroundColor) && inside(intersection, shown(surface.getBoundingClientRect(), surface.parentElement, styleOf(surface).position)));
      });
      if (underFocusSurface) continue;
      issues.push({ ref: ref(el, ringed), rule: "clearance", element: describe(el), detail: `${state ? `${state}, ` : ""}its painted box crosses the focus ring of ${describe(ringed)}` });
      break;
    }
  }
  return issues;
}
