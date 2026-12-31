export { whenInView };

/**
 * Calls `seen` once, when `element` is far enough on the screen to have been seen: half of it is, or it takes up half of
 * the screen, as one much taller than the screen does. Where the browser can't say, that's at once. It returns what
 * stops the wait.
 *
 * @internal
 */
function whenInView(element: Element, seen: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    seen();
    return () => {};
  }
  const observer = new IntersectionObserver(
    (observed) => {
      const { intersectionRatio, intersectionRect, rootBounds } = observed.at(-1)!;
      if (intersectionRatio < 0.5 && !(rootBounds && intersectionRect.height * 2 >= rootBounds.height)) return;
      observer.disconnect();
      seen();
    },
    // Told often enough that a very tall one is heard of while it takes up the screen.
    { threshold: Array.from({ length: 21 }, (_, step) => step / 20) },
  );
  observer.observe(element);
  return () => observer.disconnect();
}
