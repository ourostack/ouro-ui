"use client";

import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { locateMatch, rangesIn } from "@/registry/ouro/lib/ouro/find-messages";
import type { MessageFind, MessageFindResult } from "@/registry/ouro/lib/ouro/find-messages";

export { useFindHighlights, ALL_MATCHES, CURRENT_MATCH };

/** The name of the highlight the matches other than the current one are drawn in, for `::highlight()`. */
const ALL_MATCHES = "ouro-find";
/** The name of the highlight the current match is drawn in, for `::highlight()`. */
const CURRENT_MATCH = "ouro-find-current";
/** The frames a scroll must stand still for to have come to rest, and how many times the match is brought back. */
const REST = 8;
const RETRIES = 4;
/** Space kept between the current match and the list's edge when it scrolls to it, in pixels. */
const MARGIN = 48;

/**
 * Draws the matches of `find` in the messages drawn inside `content` with the CSS Custom Highlight API, so the text nodes
 * stay as they are, and scrolls `scroller` to the current one while focus stays put. Where the browser lacks the API, the
 * page is left as it is. `slot` is the attribute a message's element carries with its key.
 *
 * Internal: MessageList uses it; apps don't need to.
 */
function useFindHighlights(options: {
  scroller: RefObject<HTMLElement | null>;
  content: RefObject<HTMLElement | null>;
  slot: string;
  find: MessageFind | undefined;
  result: MessageFindResult;
  current: number;
  reduced: boolean;
  /** Reserves the "Jump to latest" pill's room if the scroll lands away from the true bottom, the same as a reveal's own scroll. */
  reserveJumpRoom: (room: boolean) => void;
  /** Whether the hook still owns scrolling to the current match; false once a reader gesture already took the viewport. */
  scroll?: boolean | undefined;
  /**
   * Called once the scroll the find owes has come: its current match is in view, or it has none to scroll to.
   *
   * @claim "or it has none to scroll to" registry/ouro/components/ouro/message/message-list.find-owed.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.find-owed.test.tsx::MessageList find, and its scroll thumb > marks its scroller as owing its first scroll from its first render until the match is in view, so its thumb waits) verify:testExists(registry/ouro/components/ouro/message/message-list.find-owed.test.tsx::MessageList find, and its scroll thumb > drops the mark when its find has no match, and when its find goes before its scroll comes, and never marks a list without one)
   */
  onSettled: () => void;
}): void {
  const { scroller, content, slot, find, result, current, reduced, reserveJumpRoom, scroll = true } = options;

  const target = find === undefined ? null : locateMatch(result, current);
  const hasTarget = target !== null;
  const query = find?.query ?? "";
  const fold = find?.fold;
  const locale = find?.locale;
  // Stryker disable next-line ObjectLiteral: the layout effect below, the hook's first, fills this before any later effect or scroll reads it.
  const latest = useRef({ result, target, reduced });
  useLayoutEffect(() => {
    latest.current = { result, target, reduced };
  });
  const settled = useRef(options.onSettled);
  useLayoutEffect(() => {
    settled.current = options.onSettled;
  });

  const signature = result.order.map((entry) => `${entry.key}:${entry.count}`).join("|");
  const drawn = useRef<Range | undefined>(undefined);
  // Set when the current match's message is not drawn yet, so the scroll is owed once it is.
  const owed = useRef(false);
  // Another scroll can land over the find's own, so once it comes to rest the match is checked again.
  const watching = useRef(0);
  const tries = useRef(0);
  // The scrollTop at which the match was already seen in view during the current watch: if the scroller rests there
  // without being displaced by another scroll, the watch has nothing to correct (#5561); if another scroll moves it
  // away before REST frames finish, the watch still brings the match back (#6051).
  const landedAt = useRef(NaN);
  const watch = () => {
    const view = scroller.current!;
    cancelAnimationFrame(watching.current);
    landedAt.current = NaN;
    let last = view.scrollTop;
    let still = 0;
    const tick = () => {
      still = view.scrollTop === last ? still + 1 : 0;
      last = view.scrollTop;
      if (still < REST) {
        watching.current = requestAnimationFrame(tick);
        return;
      }
      if (view.scrollTop === landedAt.current) return;
      if (drawn.current && ++tries.current <= RETRIES) scrollRef.current(true);
    };
    watching.current = requestAnimationFrame(tick);
  };
  const scrollToCurrent = (settle = false) => {
    const view = scroller.current!;
    const match = drawn.current!.getBoundingClientRect();
    const edge = view.getBoundingClientRect();
    const wanted = Math.min(0, match.top - edge.top - MARGIN) || Math.max(0, match.bottom - edge.bottom + MARGIN);
    // A match under a pixel off its line is where the last scroll put it: the list's held place rounds by fractions of a pixel, and chasing them moves the window again.
    const move = Math.abs(wanted) < 1 ? 0 : wanted;
    if (move === 0) {
      landedAt.current = view.scrollTop;
      owed.current = false;
      // A list that opened at its match is already where the scroll would have put it, and still needs the jump pill's room.
      if (view.scrollHeight - view.clientHeight - view.scrollTop > 2) reserveJumpRoom(true);
      settled.current();
      return;
    }
    watch();
    const top = view.scrollTop + move;
    view.scrollTo({ top, behavior: settle || latest.current.reduced ? "instant" : "smooth" });
    // A find's own scroll can land anywhere in the conversation, the same as a reveal, with no arrival ahead
    // to earn the jump pill's room the usual way.
    // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: a landing at the end needs no room, and reserving it there anyway is undone at once: the list's handlers read pinned back from the position and clear the room once pinned, so the pill never shows for it.
    if (view.scrollHeight - view.clientHeight - top > 2) reserveJumpRoom(true);
  };
  const scrollRef = useRef(scrollToCurrent);
  useLayoutEffect(
    () => () => {
      /* istanbul ignore else @preserve -- the effect below never draws without the API, so there is nothing to delete */
      if (typeof CSS !== "undefined" && "highlights" in CSS) {
        CSS.highlights.delete(ALL_MATCHES);
        CSS.highlights.delete(CURRENT_MATCH);
      }
    },
    // Stryker disable next-line ArrayDeclaration: the cleanup reads nothing from the render, so a different list still runs it only on unmount.
    [],
  );

  useLayoutEffect(() => {
    const root = content.current!;
    drawn.current = undefined;
    if (!("highlights" in CSS)) return;
    if (query === "") {
      CSS.highlights.delete(ALL_MATCHES);
      CSS.highlights.delete(CURRENT_MATCH);
      return;
    }
    const spec: MessageFind = { query, fold, locale };
    let currentRange: Range | undefined;
    const draw = () => {
      const { result: now, target: goal } = latest.current;
      const others: Range[] = [];
      const wanted: Range[] = [];
      currentRange = undefined;
      for (const element of root.querySelectorAll(`[${slot}]`)) {
        const key = element.getAttribute(slot)!;
        if (!now.counts.has(key)) continue;
        const found = [...element.querySelectorAll("[data-ouro-message-content]")].flatMap((part) => rangesIn(part, spec));
        // Stryker disable next-line OptionalChaining: goal is null only when the result has no matches, and then no element passes the counts check above.
        const place = goal?.key === key ? Math.min(goal.occurrence, found.length - 1) : -1;
        found.forEach((range, index) => (index === place ? (currentRange = range) : others.push(range)));
      }
      if (currentRange) wanted.push(currentRange);
      CSS.highlights.set(ALL_MATCHES, new Highlight(...others));
      CSS.highlights.set(CURRENT_MATCH, new Highlight(...wanted));
      drawn.current = currentRange;
      // Owed until the match is in view: the list's own scroll to the message can land after this one.
      if (currentRange && owed.current) scrollRef.current();
    };
    draw();
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [content, slot, query, fold, locale, signature, target?.key, target?.occurrence]);

  useLayoutEffect(() => {
    const view = scroller.current!;
    const stop = () => {
      cancelAnimationFrame(watching.current);
      tries.current = 0;
    };
    const take = () => {
      stop();
      owed.current = false;
      settled.current();
    };
    // A reader's own gesture owns the scroll from then on.
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const name of gestures) view.addEventListener(name, take, { passive: true });
    return () => {
      stop();
      for (const name of gestures) view.removeEventListener(name, take);
    };
  }, [scroller]);

  useLayoutEffect(() => {
    if (!scroll) {
      owed.current = false;
      return;
    }
    owed.current = drawn.current === undefined && hasTarget;
    // A find with no match owes no scroll.
    if (!hasTarget) settled.current();
    if (drawn.current) scrollRef.current();
  }, [scroller, query, fold, locale, hasTarget, target?.key, target?.occurrence, scroll]);
}
