export { OLDER_CHUNK, isFlingKick, isTailAppend, rawKey, readTop, writeTop, pastEnd };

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

/**
 * Strips React's `Children.toArray` key prefix and unescapes `=` and `:` from a child key.
 *
 * @internal
 */
function rawKey(childKey: string): string {
  const at = childKey.indexOf("$");
  return at !== -1 ? childKey.slice(at + 1).replace(/=([02])/g, (_, code) => (code === "0" ? "=" : ":")) : childKey;
}
