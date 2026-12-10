import type { MessageFindLayer } from "@/registry/ouro/components/ouro/message/message-list-parts";

export { OLDER_CHUNK, isFlingKick, readTop, writeTop, pastEnd, findChunk, loadFind };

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
 * The find layer's code, a chunk of its own that a list loads with its first `find`: how it loads, the load on its way, and the
 * layer once it has come. A test replaces `load` to hold the chunk, or clears `loading` and `layer` to start without it.
 *
 * @internal
 * @claim "A test replaces `load` to hold the chunk" registry/ouro/components/ouro/message/message-list.find-open.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.find-open.test.tsx::MessageList find, at the list's opening > hides its messages at first while the find's code is held, and shows them once the cap has passed with the code still held)
 */
const findChunk: {
  load: () => Promise<typeof MessageFindLayer>;
  loading?: Promise<typeof MessageFindLayer> | undefined;
  layer?: typeof MessageFindLayer | undefined;
} = { load: () => import("@/registry/ouro/components/ouro/message/message-list-parts").then((module) => module.MessageFindLayer) };

/**
 * Loads the find layer's code once, and keeps the layer once it has come.
 *
 * @internal
 */
const loadFind = () => (findChunk.loading ??= findChunk.load().then((layer) => (findChunk.layer = layer)));
