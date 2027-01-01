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
  let threshold = 0.5;
  const observe = () => new IntersectionObserver((observed) => {
    const { intersectionRatio, intersectionRect, boundingClientRect, rootBounds } = observed.at(-1)!;
    if (intersectionRatio >= 0.5 || (rootBounds && intersectionRect.height * 2 >= rootBounds.height)) {
      observer.disconnect();
      seen();
      return;
    }
    // Stryker disable next-line EqualityOperator: at equal heights both branches give 0.5, so the observer is unchanged.
    const next = rootBounds && boundingClientRect.height > rootBounds.height
      ? rootBounds.height / (2 * boundingClientRect.height)
      : 0.5;
    if (next !== threshold) {
      threshold = next;
      observer.disconnect();
      observer = observe();
      observer.observe(element);
    }
  }, { threshold: [0, threshold] });
  let observer = observe();
  observer.observe(element);
  return () => observer.disconnect();
}
