// Ouro Feel's cut-text check: a line of text that a hard edge cuts across its height, so a person sees the top or the bottom of
// the letters and not the line. Two things cut a line this way: an ancestor that clips (`overflow: hidden | clip`, or a
// `clip-path` polygon) with no fade, and an opaque element drawn over part of it. A line that is whole, wholly hidden, scrolling
// at the edge of an `overflow: auto | scroll` box or a tall clipping pane, ellipsised, line-clamped to whole lines, or fading out under a mask is left alone. It takes
// no engine's help, so it runs the same in Chromium and WebKit; test/feel-text-cut.test.tsx proves it faults a known-bad cut.

/** One line of text a hard edge cuts, and what cuts it. */
export interface CutText {
  /** The line's text, shortened. */
  text: string;
  /** The component and part markers and the start of the tag of the element that cuts it. */
  cutBy: string;
  /** How much of the line's height shows, 0 to 1. */
  shown: number;
}

/** The share of a line that shows must sit between these for the line to read as cut, not whole and not gone. */
const WHOLE = 0.92;
const GONE = 0.08;
/** An opaque (see `opaque`) head that also blurs what is behind it at least this many px is glass: it washes the text under it out rather than slicing it. */
const WASH_BLUR_PX = 48;
/** A clipping box taller than this many lines is a pane or list whose edge scrolls, not a row that cuts its own text. */
const ROW_LINES = 4;

function label(element: Element): string {
  const marks = [...element.attributes].filter((a) => a.name.startsWith("data-ouro") || a.name === "data-slot").map((a) => `${a.name}=${a.value}`);
  return `<${element.tagName.toLowerCase()}${marks.length ? ` ${marks.join(" ")}` : ""}>`;
}

function fades(style: CSSStyleDeclaration): boolean {
  const mask = style.maskImage || style.getPropertyValue("-webkit-mask-image");
  return mask !== "" && mask !== "none";
}

/** The box a `clip-path: polygon(...)` in pixels leaves showing, as left/top/right/bottom from the element's own box, or null for any other shape. */
function polygonBox(clipPath: string, box: DOMRect): { top: number; bottom: number } | null {
  const match = /^polygon\((.*)\)$/.exec(clipPath.trim());
  if (match === null) return null;
  const ys = [...match[1]!.matchAll(/(-?[\d.]+)(px|%)?\s+(-?[\d.]+)(px|%)?/g)].map((m) => (m[4] === "%" ? (Number(m[3]) / 100) * box.height : Number(m[3])));
  if (ys.length === 0 || ys.some((y) => !Number.isFinite(y))) return null;
  return { top: box.top + Math.min(...ys), bottom: box.top + Math.max(...ys) };
}

/** The share of `line`'s height inside `top`..`bottom`. */
function inside(line: DOMRect, top: number, bottom: number): number {
  // The text's box carries padding above and below the letters, so a tight box that holds the letters whole is not a cut.
  const pad = line.height * 0.12;
  const ink = line.height - 2 * pad;
  return Math.max(0, Math.min(line.bottom - pad, bottom) - Math.max(line.top + pad, top)) / ink;
}

/** An element drawn over others, so it can cover text: positioned, or inside something positioned. */
function floats(element: Element): boolean {
  for (let el: Element | null = element; el !== null; el = el.parentElement) {
    if (["absolute", "fixed", "sticky"].includes(getComputedStyle(el).position)) return true;
  }
  return false;
}

/** The element and everything it sits in draw at nearly full strength. */
function solid(element: Element): boolean {
  for (let el: Element | null = element; el !== null; el = el.parentElement) if (Number(getComputedStyle(el).opacity) < 0.9) return false;
  return true;
}

/** The element, or something it sits in, blurs what is behind it by at least `WASH_BLUR_PX`. */
function washes(element: Element): boolean {
  for (let el: Element | null = element; el !== null; el = el.parentElement) {
    const style = getComputedStyle(el);
    const filter = style.getPropertyValue("backdrop-filter") || style.getPropertyValue("-webkit-backdrop-filter");
    const blur = /blur\(\s*([\d.]+)px/.exec(filter);
    if (blur !== null && Number(blur[1]) >= WASH_BLUR_PX) return true;
  }
  return false;
}

function opaque(style: CSSStyleDeclaration): boolean {
  if (/^(color|oklch|oklab|lab|lch|hwb)\(/.test(style.backgroundColor)) return !style.backgroundColor.includes("/");
  const m = /rgba?\(([^)]+)\)/.exec(style.backgroundColor);
  if (m === null) return false;
  const parts = m[1]!.split(/[ ,/]+/).filter(Boolean);
  return parts.length < 4 || Number(parts[3]) >= 0.9;
}

/** Every line of text under `root` that a hard edge cuts across its height. */
export function cutText(root: ParentNode = document): CutText[] {
  const found: CutText[] = [];
  const walker = document.createTreeWalker(root instanceof Document ? root.body : (root as Node), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const owner = node.parentElement;
    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (owner === null || text === "" || !owner.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || ["SCRIPT", "STYLE"].includes(owner.tagName)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      if (line.width < 1 || line.height < 4) continue;
      let worst: CutText | null = null;
      const note = (cutBy: Element, shown: number) => {
        if (shown > GONE && shown < WHOLE && (worst === null || shown < worst.shown)) worst = { text: text.slice(0, 40), cutBy: label(cutBy), shown: Math.round(shown * 100) / 100 };
      };
      // A line scrolled out of the box that holds it is not on screen, whatever sits at that spot.
      let scrolledOut = false;
      for (let el: Element | null = owner; el !== null && !scrolledOut; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (style.overflowY === "visible") continue;
        const box = el.getBoundingClientRect();
        scrolledOut = line.bottom <= box.top || line.top >= box.bottom;
      }
      if (scrolledOut) continue;
      let faded = false;
      for (let el: Element | null = owner; el !== null; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (fades(style)) { faded = true; break; }
        const clipsY = style.overflowY === "hidden" || style.overflowY === "clip";
        if (clipsY && style.textOverflow !== "ellipsis" && !(style.getPropertyValue("-webkit-line-clamp").match(/^[1-9]/) && style.display.includes("box"))) {
          // A pane or list that clips is a scroll edge, not a cut: only a row, control or toolbar a few lines tall counts.
          const box = el.getBoundingClientRect();
          if (el.scrollTop === 0 && box.height <= line.height * ROW_LINES) note(el, inside(line, box.top, box.bottom));
        }
        if (style.clipPath !== "none") {
          const box = polygonBox(style.clipPath, el.getBoundingClientRect());
          if (box !== null) note(el, inside(line, box.top, box.bottom));
        }
      }
      if (faded) continue;
      const x = line.left + line.width / 2;
      const probes = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => line.top + line.height * f);
      const hits = probes.map((y) => (y >= 0 && y < innerHeight && x >= 0 && x < innerWidth ? document.elementFromPoint(x, y) : null));
      if (hits.every((hit) => hit !== null)) {
        const over = hits.map((hit) => !owner.contains(hit) && !hit!.contains(owner) && opaque(getComputedStyle(hit!)) && floats(hit!) && solid(hit!) && !washes(hit!));
        const covered = over.filter(Boolean).length;
        if (covered > 0 && covered < over.length) note(hits[over.indexOf(true)]!, 1 - covered / over.length);
      }
      if (worst !== null) found.push(worst);
    }
  }
  return found;
}
