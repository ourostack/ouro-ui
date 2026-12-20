export { OLDER_CHUNK, SLOT, canTransitionScrollBand, isFlingKick, isPurePrepend, isSteadyBandHit, isTailAppend, items, paceBand, pickDripCount, plainTextWithoutLayout, readTop, scrollFeedback, topItems, writeTop, pastEnd };

type ListView = { windowed: boolean; keys: readonly string[]; reach: unknown };

/**
 * The messages in the list: Ouro's `Message`s, and an app's own message components, each marked
 * `data-ouro-message-list-item` on its root.
 * @internal
 * @claim "and an app's own message components" registry/ouro/components/ouro/message/message-list.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.test.tsx::MessageList > keeps the reader's place among an app's own messages marked data-ouro-message-list-item, and announces them as it does Messages)
 */
const items = '[data-ouro="message"], [data-ouro-message-list-item]';

/**
 * What marks each child's slot, holding the child's key.
 * @internal
 * @claim "What marks each child's slot" registry/ouro/components/ouro/message/message-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.windowing.test.tsx::MessageList windowing > puts each child in a slot that draws no box, keeping a continued message's spacing, in a list of any length)
 */
const SLOT = "data-ouro-message-list-slot";

function topItemsByQuery(content: Element): HTMLElement[] {
  const found = content.querySelectorAll<HTMLElement>(items);
  // Stryker disable next-line ConditionalExpression,EqualityOperator: 0 or 1 element cannot hold a nested message; returning directly spares allocating a Set on single-item slots.
  if (found.length <= 1) return [...found];
  const seen = new Set<Element>(found);
  const out: HTMLElement[] = [];
  outer: for (const item of found) {
    for (let parent = item.parentElement!; parent !== content; parent = parent.parentElement!) {
      if (seen.has(parent)) continue outer;
    }
    out.push(item);
  }
  return out;
}

const isItem = (element: Element): element is HTMLElement => element.matches(items);

/**
 * Read slots in order, stopping at the outer message so its replies and controls need no search.
 * @internal
 */
function topItems(content: Element): HTMLElement[] {
  if (content.childElementCount === 0) return [];
  if (!content.hasAttribute("data-ouro-message-list-content") && !content.hasAttribute(SLOT)) return topItemsByQuery(content);
  const found: HTMLElement[] = [];
  const visit = (parent: Element) => {
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
      if (isItem(child)) found.push(child);
      // Walk small wrappers such as a heading beside its message; let the browser search larger subtrees.
      else if (child.hasAttribute(SLOT) || child.childElementCount <= 4) visit(child);
      else found.push(...topItemsByQuery(child));
    }
  };
  visit(content);
  return found;
}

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
 * Whether only older messages arrived, with every prior key still in order at the end.
 *
 * @internal
 * @claim "with every prior key still in order at the end" registry/ouro/components/ouro/message/message-list-styles.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-styles.test.tsx::identifies older history only when the entire previous conversation is still the suffix)
 */
function isPurePrepend(before: readonly string[], after: readonly string[], known: readonly Element[], now: readonly Element[]): boolean {
  const added = after.length - before.length;
  return added > 0 && before.length > 0 && known.length > 0 && now.at(-1) === known.at(-1) && before.every((key, i) => after[added + i] === key);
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

/** A scroll adjustment and the wheel travel since it landed. @internal */
export interface ScrollPayment {
  from: number;
  to: number;
  delta: number;
  sameWay: boolean;
  minimum: number;
}

/**
 * A native scroll can start from either side of a write. Compare both reachable destinations,
 * leaving an ambiguous position alone until the wheel catches up.
 * @internal
 */
function scrollFeedback({ from, to, delta, sameWay, minimum }: ScrollPayment, position: number, end: number): "echo" | "landed" | null {
  const distance = Math.abs(to - from);
  const error = (start: number) => Math.abs(position - Math.max(0, Math.min(end, start + delta)));
  const oldError = error(from);
  const newError = error(to);
  const tolerance = Math.max(120, Math.abs(delta) + 40);
  if (
    Math.sign(position - to) === Math.sign(from - to) &&
    newError >= Math.max(minimum, distance / 2) &&
    oldError <= Math.min(tolerance, distance / (sameWay ? 2 : 4)) &&
    (sameWay ? oldError < newError : oldError * 3 < newError)
  ) return "echo";
  return newError <= tolerance ? "landed" : null;
}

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
 * Whether a steady scroll stays strictly inside the already-drawn contiguous overscan band so `windowSync` can return in constant time.
 *
 * @internal
 */
function isSteadyBandHit(
  drawnFrom: number,
  drawnTo: number,
  lastIndex: number,
  byCode: boolean,
  overscan: number,
  starts: readonly number[],
  extents: readonly number[],
  viewTop: number,
  viewBottom: number,
): boolean {
  const margin = Math.max(0, overscan - 60);
  const keep = (byCode ? 8 : 2) * overscan;
  return (
    (drawnFrom === 0 || (starts[drawnFrom]! <= viewTop - margin && starts[drawnFrom]! + extents[drawnFrom]! > viewTop - keep)) &&
    (drawnTo === lastIndex || (starts[drawnTo]! + extents[drawnTo]! >= viewBottom + margin && starts[drawnTo]! < viewBottom + keep))
  );
}

/**
 * Draw arrivals nearest the reader first. Only a fully covered view can defer new in-view rows on arrival.
 *
 * @internal
 * @claim "Only a fully covered view" registry/ouro/components/ouro/message/message-list-styles.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-styles.test.tsx::paceBand > keeps in-view arrivals synchronous when drawn rows have a gap or leave part of the viewport uncovered, and paces in-view non-scroll arrivals when contiguously covered)
 */
function paceBand(
  inBand: string[],
  from: number,
  drawn: ReadonlySet<string | null>,
  arriving: ReadonlySet<string>,
  exposed: ReadonlySet<string>,
  everOut: ReadonlySet<string>,
  farJump: boolean,
  byCode: boolean,
  pinned: boolean,
  reach: { key: string } | null,
  budget: number,
  widenSlice: boolean,
  clientHeight: number,
  starts: readonly number[],
  extents: readonly number[],
  viewTop: number,
  viewBottom: number,
): readonly [inBand: string[], later: string[], transitionBand: boolean, shouldDrip: boolean] {
  type Row = [key: string, index: number, distance: number];
  const above: Row[] = [];
  const below: Row[] = [];
  const outside: Row[] = [];
  let sawDrawn = false;
  let covered = viewTop;
  let coversTop = false;
  for (const [at, key] of inBand.entries()) {
    const idx = from + at;
    const start = starts[idx]!;
    const end = start + extents[idx]!;
    if (drawn.has(key)) {
      if (end <= viewTop || start >= viewBottom) continue;
      sawDrawn = true;
      if (start <= viewTop) coversTop = true;
      if (start <= covered + 1) covered = Math.max(covered, end);
    } else if (arriving.has(key)) {
      const off = Math.max(viewTop - end, start - viewBottom);
      if (off > -1) outside.push([key, idx, off]);
      else if (!exposed.has(key)) (sawDrawn ? below : above).push([key, idx, off]);
    }
  }
  const deferInView = coversTop && covered >= viewBottom && !pinned && reach === null && !byCode;
  // Work outwards from the first visible drawn row, then take offscreen rows in distance order.
  const visible = below.concat(above.reverse());
  const waiting = (deferInView ? visible : visible.filter(([key]) => everOut.has(key))).concat(outside.sort((a, b) => a[2] - b[2]));
  const olderPage = waiting.length > 0 && !exposed.has(waiting[0]![0]);
  const maxPx = olderPage ? Math.min(clientHeight, 160) : widenSlice ? Math.min(clientHeight, 320) : clientHeight;
  const maxRows = olderPage ? 2 : budget;
  const spent = pickDripCount(waiting, budget, maxPx, maxRows, (item) => extents[item[1]]!);
  const later = waiting.slice(spent).map((item) => item[0]);
  if (later.length > 0 && later.length < inBand.length) {
    const deferred = new Set(later);
    return [inBand.filter((key) => !deferred.has(key)), later, deferInView && !farJump && budget === 0, true];
  }
  return [inBand, later, false, false];
}
