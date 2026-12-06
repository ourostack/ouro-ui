export { drawScrollThumbs, scrollThumbsRef };

type Draw = typeof import("@/registry/ouro/lib/ouro/scroll-thumb-draw");
let loaded: Draw | undefined;
let loading: Promise<Draw> | undefined;

/**
 * Draws Ouro's scroll thumbs beside an Ouro scroll surface (`drawScrollThumbs` in `scroll-thumb-draw.ts`), loading
 * that code the first time any surface asks, so a page's first JavaScript carries only this. Once loaded, a surface
 * that mounts later draws its thumbs at once. Returns the function that stops them, which also stops a draw still
 * waiting for the code.
 *
 * Internal: Ouro UI's scroll surfaces call it; apps don't need to.
 *
 * @example
 * useLayoutEffect(() => drawScrollThumbs(viewportRef.current!), []);
 * @claim "loading that code the first time any surface asks" registry/ouro/lib/ouro/scroll-thumb.test.ts verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > draws nothing for a surface stopped before its code has loaded)
 */
function drawScrollThumbs(scroller: HTMLElement): () => void {
  let stop: (() => void) | undefined;
  let stopped = false;
  const draw = (module: Draw) => {
    if (!stopped) stop = module.drawScrollThumbs(scroller);
  };
  if (loaded) draw(loaded);
  else void (loading ??= import("@/registry/ouro/lib/ouro/scroll-thumb-draw").then((module) => (loaded = module))).then(draw);
  return () => {
    stopped = true;
    stop?.();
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
