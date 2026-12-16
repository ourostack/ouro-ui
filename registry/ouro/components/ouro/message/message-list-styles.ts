export { OLDER_CHUNK, canTransitionScrollBand, createScrollAnchorCache, isFlingKick, isSteadyBandHit, isTailAppend, pickDripCount, plainTextWithoutLayout, readTop, writeTop, pastEnd };
export type { CachedAnchorBox, ScrollAnchorCache };

type ListView = { windowed: boolean; keys: readonly string[]; reach: unknown };

/**
 * Whether `next` only appended children at the end while keeping the same windowing mode and no pending reveal.
 *
 * @internal
 * @claim "Whether `next` only appended children at the end" registry/ouro/components/ouro/message/message-list-styles.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-styles.test.tsx::isTailAppend > identifies pure tail appends in both whole and windowed modes and rejects every other change)
 */
function isTailAppend(last: ListView | null, next: ListView): boolean {
  return (
    last !== null &&
    last.windowed === next.windowed &&
    last.reach === null &&
    next.reach === null &&
    last.keys.length > 0 &&
    next.keys.length > last.keys.length &&
    last.keys.every((key, i) => next.keys[i] === key)
  );
}

/**
 * How many older messages go into a list in a frame when a page of them comes at once, to keep each frame short. Shared with
 * the tests, so they read this number rather than a copy of it.
 *
 * @internal
 * @claim "How many older messages go into a list in a frame" registry/ouro/components/ouro/message/message-list.prepend.test.tsx verify:fileLine(registry/ouro/components/ouro/message/message-list.prepend.test.tsx, /puts a page of \$\{PAGE\} older messages in over several frames/)
 * @claim "How many older messages go into a list in a frame" registry/ouro/components/ouro/message/message-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.windowing.test.tsx::MessageList windowing > commits once in the task a page of older messages lands in, holding the reader's row, and draws the page's rows the overscan reaches in later frames, a chunk at most a frame)
 */
const OLDER_CHUNK = 20;

/**
 * Whether a frame's scrolled distance is a kick of the reader's fling, not a jump (End from far up, a link to an old
 * message): `going` says a scroll event since the last frame went on with one already found to be the reader's, which a long
 * frame (a busy page mid-fling) can leave stale, false, on the one frame that first sees a jump-sized distance the reader's
 * own still-latched scroll produced; `scrolling` never goes stale this way, since only `scrollend` clears it. Shared with the
 * tests, so they read this one decision rather than a copy of it.
 *
 * @internal
 * @claim "`going` says a scroll event since the last frame" registry/ouro/components/ouro/message/message-list.springs.touch.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.springs.touch.test.tsx::follows the whole of a fling through a long frame, and settles only once it stops)
 */
const isFlingKick = (going: boolean, scrolling: boolean, scrolled: number, viewHeight: number) => going || scrolling || Math.abs(scrolled) < viewHeight;

/**
 * Where a list's reader is, in the scroll position apps know. The one place the list reads it, so the scroller's direction can
 * change in one place.
 *
 * @internal
 * @claim "The one place the list reads it" registry/ouro/components/ouro/message/message-list-styles.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-styles.test.tsx::scroll position seam > reads and writes the scroller's own scrollTop, and pastEnd is the scroll range)
 */
const readTop = (scroller: HTMLElement) => scroller.scrollTop;

/**
 * Puts a list's reader at `top`, in the same scroll position `readTop` reads.
 *
 * @internal
 */
const writeTop = (scroller: HTMLElement, top: number) => {
  scroller.scrollTop = top;
};

/**
 * The scroll position where the list ends: its scroll range.
 *
 * @internal
 */
const pastEnd = (scroller: HTMLElement) => scroller.scrollHeight - scroller.clientHeight;

const COMPLEX_SPEECH_TAGS = new Set(
  "BR HR TABLE TR TD TH LI UL OL PRE BLOCKQUOTE SCRIPT STYLE TEMPLATE SELECT TEXTAREA OPTION NOSCRIPT SVG".split(" "),
);
const BLOCK_SPEECH_TAGS = new Set(
  "P DIV H1 H2 H3 H4 H5 H6 SECTION ARTICLE HEADER FOOTER ASIDE MAIN NAV FIGURE FIGCAPTION".split(" "),
);
// Escape letters inside unused text-transform utility names so Tailwind's source scanner does not emit rules for them.
const HIDDEN_OR_TRANSFORM_CLASSES = new Set("hidden sr-only invisible uppercase lower\x63ase capita\x6cize".split(" "));

/**
 * Reads plain spoken text without `.innerText` when `el` is a single-block plain-text subtree, or `null` when `.innerText` is needed.
 *
 * @internal
 */
function plainTextWithoutLayout(el: Pick<HTMLElement, "textContent" | "children" | "childNodes">): string | null {
  if (Object.hasOwn(el, "innerText")) return null;
  const text = el.textContent.trim();
  if (/[\r\n\t]| {2}/.test(text)) return null;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: fast path skips allocating the stack when el has no child elements; the loop below returns the same text.
  if (el.children.length === 0) return text;
  const stack: Element[] = [el as Element];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let blocks = 0;
    let inlineText = false;
    for (const child of cur.childNodes) {
      if (child.nodeType === 3) {
        if ((child as Text).data.trim().length > 0) inlineText = true;
        continue;
      }
      if (child.nodeType !== 1) continue;
      const elem = child as Element;
      const tag = elem.tagName.toUpperCase();
      if (COMPLEX_SPEECH_TAGS.has(tag)) return null;
      if (elem.hasAttribute("hidden") || elem.getAttribute("aria-hidden") === "true" || elem.hasAttribute("style")) return null;
      for (const cls of elem.classList) if (HIDDEN_OR_TRANSFORM_CLASSES.has(cls)) return null;
      if (BLOCK_SPEECH_TAGS.has(tag)) blocks++;
      else if (elem.textContent!.trim().length > 0) inlineText = true;
      stack.push(elem);
    }
    if (blocks > (inlineText ? 0 : 1)) return null;
  }
  return text;
}

/**
 * Bounds an off-screen drip slice to at most `maxRows` and `maxPx` pixels (always at least 1 row when `budget > 0` and `waiting` is non-empty).
 *
 * @internal
 * @claim "Bounds an off-screen drip slice to at most `maxRows` and `maxPx` pixels (always at least 1 row when `budget > 0` and `waiting` is non-empty)." registry/ouro/components/ouro/message/message-list-styles.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-styles.test.tsx::pickDripCount > bounds off-screen slices to maxRows and maxPx while always mounting at least one row when budget allows)
 */
function pickDripCount<T>(waiting: readonly T[], budget: number, maxPx: number, maxRows: number, extentOfItem: (item: T) => number): number {
  const cap = Math.min(budget, waiting.length, Math.max(1, maxRows));
  let spent = 0;
  let pixels = 0;
  while (spent < cap) {
    const height = extentOfItem(waiting[spent]!);
    if (spent > 0 && pixels + height > maxPx) break;
    pixels += height;
    spent++;
  }
  return spent;
}

/**
 * Whether an active reader scroll's off-screen overscan band slide can commit via `startTransition` while at least `safePx` of mounted rows cover both viewport edges.
 *
 * @internal
 */
function canTransitionScrollBand(s: {
  scrolled: boolean;
  wide: boolean;
  farJump: boolean;
  byCode: boolean;
  arrivingCount: number;
  chunked: boolean;
  drawnFrom: number;
  drawnTo: number;
  lastIndex: number;
  starts: readonly number[];
  extents: readonly number[];
  viewTop: number;
  viewBottom: number;
  safePx: number;
}): boolean {
  if (!s.scrolled || !s.wide || s.farJump || s.byCode || s.arrivingCount > 0 || s.chunked) return false;
  return (
    (s.drawnFrom === 0 || s.starts[s.drawnFrom]! <= s.viewTop - s.safePx) &&
    (s.drawnTo === s.lastIndex || s.starts[s.drawnTo]! + s.extents[s.drawnTo]! >= s.viewBottom + s.safePx)
  );
}

/**
 * Content-relative box cached across steady scroll events within one geometry epoch.
 *
 * @internal
 */
type CachedAnchorBox = { at: number; bottom: number };

/**
 * Scroll-epoch geometry and `overflow-anchor` cache shared across steady scroll events.
 *
 * @internal
 */
interface ScrollAnchorCache {
  items: Element[] | undefined;
  boxes: Map<Element, CachedAnchorBox | null> | undefined;
  anchoring: boolean | undefined;
  inlineAnchor: string | undefined;
  offsetTop: number | undefined;
  viewSnap: { originAtZero: number; height: number; translate: string; pad: number } | undefined;
  wheelFloorChecked: boolean;
  clear(): void;
  clearGeometry(): void;
  measure(node: Element, getOrigin: () => number, readBox: (node: Element) => { top: number; bottom: number } | null): CachedAnchorBox | null;
  readAnchoring(inlineValue: string, readComputed: () => boolean): boolean;
}

/**
 * Reuses DOM geometry and `overflow-anchor` reads across steady scroll events within one layout epoch.
 *
 * @internal
 */
function createScrollAnchorCache(): ScrollAnchorCache {
  const cache: ScrollAnchorCache = {
    items: undefined,
    boxes: undefined,
    anchoring: undefined,
    inlineAnchor: undefined,
    offsetTop: undefined,
    viewSnap: undefined,
    wheelFloorChecked: false,
    clear() {
      cache.clearGeometry();
      cache.anchoring = undefined;
      cache.inlineAnchor = undefined;
    },
    clearGeometry() {
      cache.items = undefined;
      cache.boxes = undefined;
      cache.offsetTop = undefined;
      cache.viewSnap = undefined;
      cache.wheelFloorChecked = false;
    },
    measure(node, getOrigin, readBox) {
      const boxes = cache.boxes;
      if (boxes?.has(node)) return boxes.get(node)!;
      const box = readBox(node);
      const entry = box === null ? null : { at: box.top - getOrigin(), bottom: box.bottom - getOrigin() };
      boxes?.set(node, entry);
      return entry;
    },
    readAnchoring(inlineValue, readComputed) {
      if (cache.anchoring !== undefined && cache.inlineAnchor === inlineValue) return cache.anchoring;
      cache.inlineAnchor = inlineValue;
      return (cache.anchoring = readComputed());
    },
  };
  return cache;
}

/**
 * Whether a steady scroll event stays strictly inside the already-drawn contiguous overscan band so `windowSync` can return in constant time.
 *
 * @internal
 */
function isSteadyBandHit(s: {
  scrolled: boolean;
  wide: boolean;
  hasBand: boolean;
  arrivingCount: number;
  chunked: boolean;
  farJump: boolean;
  settingNull: boolean;
  widenSlice: boolean;
  budget: number;
  drawnFrom: number;
  drawnTo: number;
  heldSize: number;
  lastIndex: number;
  byCode: boolean;
  overscan: number;
  starts: readonly number[];
  extents: readonly number[];
  viewTop: number;
  viewBottom: number;
}): boolean {
  if (
    !s.scrolled ||
    !s.wide ||
    !s.hasBand ||
    s.arrivingCount > 0 ||
    s.chunked ||
    s.farJump ||
    !s.settingNull ||
    s.widenSlice ||
    s.budget > 0 ||
    s.heldSize !== s.drawnTo - s.drawnFrom + 1
  )
    return false;
  const margin = Math.max(0, s.overscan - 60);
  const keep = (s.byCode ? 8 : 2) * s.overscan;
  return (
    (s.drawnFrom === 0 || (s.starts[s.drawnFrom]! <= s.viewTop - margin && s.starts[s.drawnFrom]! + s.extents[s.drawnFrom]! > s.viewTop - keep)) &&
    (s.drawnTo === s.lastIndex || (s.starts[s.drawnTo]! + s.extents[s.drawnTo]! >= s.viewBottom + margin && s.starts[s.drawnTo]! < s.viewBottom + keep))
  );
}
