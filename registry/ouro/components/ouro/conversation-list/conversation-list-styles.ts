export { CONVERSATION_ROW_HEIGHT, CONVERSATION_ROW_HEIGHT_TIGHT, planConversationWindow, stepConversationOverscan };
export type { ConversationListLines, ConversationWindowPlan };

/** How many lines a row draws: the name and title, and with a preview, the message's own line. */
type ConversationListLines = "two-line" | "three-line";
/** A row's height in pixels, by its lines: what a list takes its rows to be before it measures them. */
const CONVERSATION_ROW_HEIGHT: Readonly<Record<ConversationListLines, number>> = Object.freeze({ "two-line": 58, "three-line": 80 });
/** A row's height in pixels with `spacing="tight"`, by its lines. */
const CONVERSATION_ROW_HEIGHT_TIGHT: Readonly<Record<ConversationListLines, number>> = Object.freeze({ "two-line": 56, "three-line": 76 });

/** The rows a scroll commits at once and the rows it leaves for a later frame. */
interface ConversationWindowPlan {
  immediate: [number, number] | null;
  deferred: [number, number] | null;
}

/**
 * Splits a scroll's new window in two: the rows in the view, which must be drawn before the frame paints, and the rows only in
 * the overscan, which can follow. Rows already drawn stay in the immediate range where it overlaps them, so none unmounts and
 * mounts again. Where the rows in view are drawn already, or none is in view, nothing is committed at once.
 * @claim "Splits a scroll's new window in two" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::planConversationWindow > commits only the rows in view at once after a jump, and the overscan later)
 * @claim "Rows already drawn stay in the immediate" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::planConversationWindow > keeps the rows drawn that overlap the new window when it steps past them)
 * @claim "Where the rows in view are drawn" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::planConversationWindow > commits nothing at once when the rows in view are drawn already)
 * @claim "Where the rows in view are drawn" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::planConversationWindow > commits nothing at once for a view below the list, and fills the overscan later)
 * @internal
 */
function planConversationWindow(opts: {
  offsets: readonly number[];
  total: number;
  top: number;
  bottom: number;
  overscan: number;
  was: readonly [number, number];
  scrolled: boolean;
}): ConversationWindowPlan {
  const { offsets: at, total: height, top, bottom, overscan: pad, was, scrolled } = opts;
  let fullFirst = at.length;
  let fullLast = 0;
  let visFirst = at.length;
  let visLast = 0;
  at.forEach((offset, index) => {
    const end = at[index + 1] ?? height;
    if (end > top - pad && offset < bottom + pad) {
      fullFirst = Math.min(fullFirst, index);
      fullLast = index + 1;
      if (end > top && offset < bottom) {
        visFirst = Math.min(visFirst, index);
        visLast = index + 1;
      }
    }
  });
  // Until the first scroll, rows rendered on the first frame stay: measuring narrows the window, and a row or section
  // that unmounts after the first paint would make the first frame differ from the finished screen.
  // Stryker disable next-line EqualityOperator: an empty window (nothing reaches the view) keeps the last one either way.
  // Stryker disable next-line ConditionalExpression: with an empty range the unions below leave the window as it was.
  if (!scrolled && fullLast > 0) {
    // Stryker disable next-line MethodExpression: the first frame's window starts at the top, so min and max agree until a scroll.
    fullFirst = Math.min(fullFirst, was[0]);
    fullLast = Math.max(fullLast, was[1]);
    // A first window that already covers the view does not grow once measured rows are shorter than the estimates.
    // Stryker disable next-line ConditionalExpression: a window ending exactly at the view's bottom covers it either way.
    // Stryker disable next-line EqualityOperator: a window ending exactly at the view's bottom covers it either way.
    if ((at[was[1]] as number) >= bottom) fullLast = was[1];
    // Stryker disable next-line ConditionalExpression: before the first scroll the window starts at the top, as the plan does (the min above), so only its end can differ.
    return { immediate: was[0] !== fullFirst || was[1] !== fullLast ? [fullFirst, fullLast] : null, deferred: null };
  }
  if (was[0] === fullFirst && was[1] === fullLast) return { immediate: null, deferred: null };
  // A view no row reaches (its first row past the last, its last before the first) counts as drawn: only the overscan fills in.
  if (was[0] <= visFirst && was[1] >= visLast) return { immediate: null, deferred: [fullFirst, fullLast] };
  const overlaps = was[1] > fullFirst && was[0] < fullLast;
  const immFirst = overlaps ? Math.min(visFirst, Math.max(was[0], fullFirst)) : visFirst;
  const immLast = overlaps ? Math.max(visLast, Math.min(was[1], fullLast)) : visLast;
  return {
    // The drawn rows miss some of the view's here, and the immediate window holds them all, so it always changes.
    immediate: [immFirst, immLast],
    deferred: immFirst !== fullFirst || immLast !== fullLast ? [fullFirst, fullLast] : null,
  };
}

// How many overscan rows a frame mounts as the window fills in after a scroll.
const overscanStep = 4;

/**
 * Grows the drawn window `cur` toward `target` by at most four rows a frame, split above and below, so the overscan a
 * scroll leaves for later arrives a few rows at a time and no frame mounts all of it. A window that doesn't overlap the
 * target goes straight there.
 * @claim "Grows the drawn window `cur` toward" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::stepConversationOverscan > grows the window by at most four rows a frame, half above and half below, until it holds the target)
 * @claim "Grows the drawn window `cur` toward" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > draws the rows in view at once after a jump, and the overscan a few rows a frame after it)
 * @internal
 */
function stepConversationOverscan(cur: readonly [number, number], target: readonly [number, number]): [number, number] {
  const [c0, c1] = cur;
  const [t0, t1] = target;
  if (c1 <= t0 || c0 >= t1) return [t0, t1];
  const needAbove = Math.max(0, c0 - t0);
  const needBelow = Math.max(0, t1 - c1);
  // Half above and half below, and what one side doesn't need goes to the other.
  const addBelow = Math.min(needBelow, overscanStep - Math.min(needAbove, overscanStep / 2));
  const addAbove = Math.min(needAbove, overscanStep - addBelow);
  // Rows drawn past the target go now: only the target's rows stay.
  return [Math.max(t0, c0 - addAbove), Math.min(t1, c1 + addBelow)];
}
