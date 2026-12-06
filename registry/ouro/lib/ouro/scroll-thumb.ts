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
 * alone. It sits just inside the scroller's inline-end edge (its bottom edge across), as long as the share of the
 * content in view and no shorter than 24px, and moves as the content scrolls, right to left too.
 *
 * The thumbs are elements after the scroller in its parent, placed against their containing block, so they never
 * scroll with the content or add to it. Each is `aria-hidden` and marked `data-ouro-scroll-affordance`. They read
 * sizes only when the browser reports a resize, after its layout, or in the frame after a scroll or a change of
 * content, never while React commits. Returns the function that stops them and takes them away.
 *
 * Internal: Ouro UI's scroll surfaces call it; apps don't need to.
 *
 * @example
 * useLayoutEffect(() => drawScrollThumbs(viewportRef.current!), []);
 * @claim "A thumb shows on each axis that scrolls" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > shows a thumb on each axis that scrolls, sized by the share in view and placed by the scroll)
 * @claim "so a classic scrollbar (Windows, or macOS set to always show them) stands alone" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > draws none beside a scrollbar of the browser's that takes room, and none where nothing scrolls)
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
  let frame = 0;
  const place = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const style = getComputedStyle(scroller);
    const box = scroller.getBoundingClientRect();
    const left = box.left + scroller.clientLeft;
    const top = box.top + scroller.clientTop;
    const rtl = style.direction === "rtl";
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
      const track = client - inset * 2;
      const length = Math.min(track, Math.max(track * (client / (client + hidden)), shortest));
      const done = Math.min(1, Math.abs(down ? scroller.scrollTop : scroller.scrollLeft) / hidden);
      const along = (track - length) * (down || !rtl ? done : 1 - done);
      // Placed against the thumb's containing block: its padding box, as it is scrolled, or the page where there is none.
      const block = element.offsetParent instanceof HTMLElement && getComputedStyle(element.offsetParent).position !== "static" ? element.offsetParent : null;
      const origin = block ? block.getBoundingClientRect() : { left: -scrollX, top: -scrollY };
      const originLeft = origin.left + (block ? block.clientLeft - block.scrollLeft : 0);
      const originTop = origin.top + (block ? block.clientTop - block.scrollTop : 0);
      const x = down ? (rtl ? left + inset : left + scroller.clientWidth - inset - thickness) : left + inset + along;
      const y = down ? top + inset + along : top + scroller.clientHeight - inset - thickness;
      Object.assign(element.style, {
        left: `${x - originLeft}px`,
        top: `${y - originTop}px`,
        width: `${down ? thickness : length}px`,
        height: `${down ? length : thickness}px`,
      });
    }
  };
  const soon = () => {
    frame ||= requestAnimationFrame(place);
  };
  // The scroller resizes with its parent; its content changes size as children come and go; and its place in the
  // containing block moves with its parent. A resize report comes after the browser's layout and before it paints, so
  // the thumbs are placed in the frame that shows the change. A change of content observes the boxes afresh, and a
  // scroll places them in the next frame.
  const resize = new ResizeObserver(place);
  const observe = () => {
    resize.disconnect();
    resize.observe(scroller);
    if (scroller.parentElement) resize.observe(scroller.parentElement);
    for (const child of scroller.children) resize.observe(child);
  };
  const content = new MutationObserver(() => {
    observe();
    soon();
  });
  observe();
  content.observe(scroller, { childList: true, subtree: true, characterData: true });
  scroller.addEventListener("scroll", soon, { passive: true });
  return () => {
    resize.disconnect();
    content.disconnect();
    scroller.removeEventListener("scroll", soon);
    cancelAnimationFrame(frame);
    thumbs.y.remove();
    thumbs.x.remove();
  };
}

/**
 * `drawScrollThumbs` as a ref: pass it to an Ouro scroll surface's element, and React 19 stops the thumbs when the
 * element goes. It is one function for every element, so passing it never changes a ref between renders.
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
