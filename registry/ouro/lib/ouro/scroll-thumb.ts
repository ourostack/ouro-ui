export { drawScrollThumbs, scrollThumbClass, scrollThumbsRef };

/** The thumb's look: the muted foreground at half strength, as a capsule, and the system's text colour in forced colours. */
const scrollThumbClass = "pointer-events-none absolute rounded-full bg-muted-foreground opacity-50 forced-colors:bg-[CanvasText]";

// The thumb's thickness, its inset from the scroller's edges, and its shortest length, in CSS px.
const thickness = 4;
const inset = 2;
const shortest = 24;

/**
 * Draws Ouro's scroll thumbs beside an Ouro scroll surface, so a person can see that it scrolls, how much it hides and
 * where they are in it, where the browser shows them nothing: a macOS, iOS or Android overlay scrollbar takes no room
 * and draws nothing while the page is still, and a scroller with `scrollbar-width: none` has none at all.
 *
 * A thumb shows on each axis that scrolls (`auto` or `scroll` overflow with more than a pixel hidden) and has no
 * scrollbar of the browser's taking room, so a classic scrollbar (Windows, or macOS set to always show them) stands
 * alone. It sits just inside the scroller's inline-end edge (its bottom edge across), its track clear of the nearest rounded corners, as
 * long as the share of the content in view and no shorter than 24px, and moves as the content scrolls, right to left too.
 *
 * The thumbs are elements after the scroller in its parent, placed against their containing block, so they never
 * scroll with the content or add to it. Each is `aria-hidden` and marked `data-ouro-scroll-affordance`. They measure
 * only when the browser reports a resize, after its layout, never while React commits; a scroll reads only how far
 * the content is scrolled and moves each thumb with a translation, in the same frame, with no layout, which the thumb
 * folds into its place when the scroll ends, so nothing at rest holds a compositing layer. Returns the
 * function that stops them and takes them away.
 *
 * Internal: Ouro UI's scroll surfaces call it; apps don't need to.
 *
 * @example
 * useLayoutEffect(() => drawScrollThumbs(viewportRef.current!), []);
 * @claim "A thumb shows on each axis that scrolls" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > shows a thumb on each axis that scrolls, sized by the share in view and placed by the scroll)
 * @claim "so a classic scrollbar (Windows, or macOS set to always show them) stands alone" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > draws none beside a scrollbar of the browser's that takes room, and none where nothing scrolls)
 * @claim "its track clear of the nearest rounded corners" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > keeps its track clear of the rounded corners of the nearest box around the scroller that has them)
 * @claim "Each is `aria-hidden` and marked `data-ouro-scroll-affordance`." registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > shows a thumb on each axis that scrolls, sized by the share in view and placed by the scroll)
 * @claim "They measure only when the browser reports a resize" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > moves the thumb of a thousand-row list in the frame it scrolls in, reading only how far it is scrolled)
 * @claim "no shorter than 24px" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > keeps a long scroll's thumb at least 24px long)
 * @claim "right to left too" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > sits on the inline-end edge and runs from the inline start, right to left too)
 * @claim "so they never scroll with the content or add to it" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > follows content that changes, adds nothing to it, and takes the thumbs away when stopped)
 * @claim "a macOS, iOS or Android overlay scrollbar takes no room" https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter verify:urlOk(https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter)
 */
function drawScrollThumbs(scroller: HTMLElement): () => void {
  const thumb = (axis: "x" | "y") => {
    const element = scroller.ownerDocument.createElement("span");
    element.setAttribute("aria-hidden", "true");
    element.setAttribute("data-ouro-scroll-affordance", axis);
    element.setAttribute("data-slot", "scroll-thumb");
    element.className = scrollThumbClass;
    element.hidden = true;
    return element;
  };
  const thumbs = { y: thumb("y"), x: thumb("x") } as const;
  scroller.after(thumbs.y, thumbs.x);
  // What a scroll needs, measured after layout: how far the content scrolls on each axis, how far its thumb travels, where
  // the thumb's track starts, and how far along it the thumb's own place was last set.
  const travel = { y: { hidden: 0, distance: 0, reverse: false, start: 0, placed: 0 }, x: { hidden: 0, distance: 0, reverse: false, start: 0, placed: 0 } };
  const along = (axis: "x" | "y") => {
    const { hidden, distance, reverse } = travel[axis];
    const done = Math.min(1, Math.abs(axis === "y" ? scroller.scrollTop : scroller.scrollLeft) / hidden);
    return distance * (reverse ? 1 - done : done);
  };
  // A scroll reads only its offsets and moves each thumb with a translation, which needs no layout, in the frame it
  // scrolls in.
  const move = () => {
    for (const axis of ["y", "x"] as const) {
      if (thumbs[axis].hidden) continue;
      const by = along(axis) - travel[axis].placed;
      thumbs[axis].style.translate = axis === "y" ? `0 ${by}px` : `${by}px 0`;
    }
  };
  // Once the scroll ends, each thumb takes its place for good and lets go of the translation, so nothing at rest holds a
  // compositing layer.
  const rest = () => {
    for (const axis of ["y", "x"] as const) {
      if (thumbs[axis].hidden) continue;
      const at = along(axis);
      travel[axis].placed = at;
      thumbs[axis].style[axis === "y" ? "top" : "left"] = `${travel[axis].start + at}px`;
      thumbs[axis].style.translate = "";
    }
  };
  // Sizes each thumb and sets where it rests at the start of the scroll. Called only from the resize observer, after layout.
  const measure = () => {
    const style = getComputedStyle(scroller);
    // The thumbs are the scroller's siblings, placed against the same box as it, so its offset is theirs: from the
    // padding box of a positioned box around them, as it is scrolled, or from the page where there is none.
    const left = scroller.offsetLeft + scroller.clientLeft;
    const top = scroller.offsetTop + scroller.clientTop;
    const rtl = style.direction === "rtl";
    // The track keeps clear of the rounded corners of the scroller, or of the nearest box around it that has them, as a
    // native scroll track does.
    let corner = 0;
    for (let each: Element | null = scroller; each && !corner; each = each.parentElement) {
      const round = getComputedStyle(each);
      corner = Math.max(...[round.borderTopLeftRadius, round.borderTopRightRadius, round.borderBottomRightRadius, round.borderBottomLeftRadius].map(parseFloat));
    }
    for (const axis of ["y", "x"] as const) {
      const element = thumbs[axis];
      const down = axis === "y";
      const client = down ? scroller.clientHeight : scroller.clientWidth;
      const hidden = (down ? scroller.scrollHeight : scroller.scrollWidth) - client;
      // A scrollbar of the browser's that takes room is the box across that axis less its client area and borders.
      // Stryker disable next-line all: headless Chromium, where mutation testing runs, hides every scrollbar, so none takes room there; WebKit's test pins this with a scrollbar that takes room.
      const borders = down ? parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) : parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      // Stryker disable next-line all: as above.
      const native = (down ? scroller.offsetWidth - scroller.clientWidth : scroller.offsetHeight - scroller.clientHeight) - borders > 0.5;
      // A one pixel threshold only absorbs rounding.
      // Stryker disable next-line EqualityOperator: no test content is exactly one pixel longer than its box.
      element.hidden = hidden <= 1 || !/auto|scroll/.test(down ? style.overflowY : style.overflowX) || native;
      if (element.hidden) continue;
      const end = Math.max(inset, Math.min(corner, client / 4));
      const track = client - end * 2;
      const length = Math.min(track, Math.max(track * (client / (client + hidden)), shortest));
      // Across a right-to-left scroller the content starts at the right, so the thumb starts there and travels left.
      const x = down ? (rtl ? left + inset : left + scroller.clientWidth - inset - thickness) : left + end;
      const y = down ? top + end : top + scroller.clientHeight - inset - thickness;
      travel[axis] = { hidden, distance: track - length, reverse: !down && rtl, start: down ? y : x, placed: 0 };
      Object.assign(element.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${down ? thickness : length}px`,
        height: `${down ? length : thickness}px`,
      });
    }
    rest();
  };
  // The scroller resizes with its parent, its content changes size as children grow or come and go, and its place in
  // the containing block moves with its parent. A resize report comes after the browser's layout and before it paints,
  // so the thumbs are measured from a layout already done, in the frame that shows the change. A child added or taken
  // away is observed afresh, and its first report measures them: content that streams into a child reports through
  // that child's size, so nothing below the scroller's own children is watched.
  // A child can come from another observer's callback, mid-delivery, where a box observed afresh at or above the depth
  // being delivered is skipped with a loop error, so new children are observed a frame later, once for a burst.
  const resize = new ResizeObserver(measure);
  let frame = 0;
  const observe = () => {
    frame = 0;
    resize.disconnect();
    resize.observe(scroller);
    resize.observe(scroller.parentElement!);
    for (const child of scroller.children) resize.observe(child);
  };
  const children = new MutationObserver(() => {
    frame ||= requestAnimationFrame(observe);
  });
  observe();
  children.observe(scroller, { childList: true });
  scroller.addEventListener("scroll", move, { passive: true });
  scroller.addEventListener("scrollend", rest);
  return () => {
    resize.disconnect();
    children.disconnect();
    scroller.removeEventListener("scroll", move);
    scroller.removeEventListener("scrollend", rest);
    cancelAnimationFrame(frame);
    thumbs.y.remove();
    thumbs.x.remove();
  };
}

/**
 * `drawScrollThumbs` as a ref: pass it to an Ouro scroll surface's element, and React 19 stops the thumbs when the
 * element goes.
 *
 * Internal: Ouro UI's scroll surfaces use it; apps don't need to.
 *
 * @example
 * <BaseSelect.List ref={scrollThumbsRef} className="overflow-y-auto" />
 * @claim "and React 19 stops the thumbs when the element goes" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::scrollThumbsRef > draws the thumbs for the element it is given, and takes them away when React lets it go)
 */
function scrollThumbsRef(element: HTMLElement | null): (() => void) | undefined {
  return element ? drawScrollThumbs(element) : undefined;
}
