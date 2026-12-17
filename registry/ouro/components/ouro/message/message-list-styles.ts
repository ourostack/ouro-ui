export { OLDER_CHUNK, canDeferWheelMarks, canTransitionScrollBand, createWheelPlaceGate, isFlingKick, isSteadyBandHit, isTailAppend, pickDripCount, plainTextWithoutLayout, readTop, writeTop, pastEnd };

/**
 * Whether `sync` and the keyboard marks may wait out a wheel scroll: no conversation switch or empty-list wait is pending, and a focused
 * message, if one is held, is still in the page. A focused message that went runs them at once so focus is not lost.
 *
 * @internal
 * @claim "no conversation switch or empty-list wait is pending" registry/ouro/components/ouro/message/message-list.wheel-place.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.wheel-place.test.tsx::canDeferWheelMarks > defers marks while the wheel turns and a focused message stays in the page, and not once it leaves, or on a switch or a wait)
 */
function canDeferWheelMarks({
  wheeling,
  waiting,
  switched,
  focusedConnected,
}: {
  wheeling: boolean;
  waiting: boolean;
  switched: boolean;
  focusedConnected: boolean;
}): boolean {
  return wheeling && !waiting && !switched && focusedConnected;
}

/**
 * Holds back the roving tabindex's `place()`, and, with focus outside the list, the marks `sync` writes, while a wheel scroll turns, and runs it at
 * once on a Tab, on focus, or once the wheel rests.
 *
 * @internal
 */
function createWheelPlaceGate(
  onPlace: () => void,
  {
    restMs = 320,
    setTimer = (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimer = (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  }: {
    restMs?: number;
    setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  } = {},
) {
  let wheeling = false;
  let stale = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (!stale) return;
    stale = false;
    onPlace();
  };
  const armRest = () => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      wheeling = false;
      flush();
    }, restMs);
  };
  return {
    onWheel() {
      wheeling = true;
      armRest();
    },
    onScroll() {
      if (wheeling) {
        stale = true;
        armRest();
        return;
      }
      onPlace();
    },
    flush,
    isWheeling: () => wheeling,
    markStale() {
      stale = true;
    },
    dispose() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      wheeling = false;
      stale = false;
    },
  };
}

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
